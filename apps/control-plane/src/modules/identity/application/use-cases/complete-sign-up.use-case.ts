import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { PasswordHasher } from "../ports/services/password-hasher.port.ts";
import type { IssueSession } from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  CompleteSignUp,
  CompleteSignUpInput,
  CompleteSignUpResult,
} from "../ports/use-cases/complete-sign-up.use-case.port.ts";

export class CompleteSignUpUseCase implements CompleteSignUp {
  readonly #transaction: IdentityTransaction;
  readonly #passwords: PasswordHasher;
  readonly #tokens: OpaqueTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #issueSession: IssueSession;

  constructor(deps: {
    transaction: IdentityTransaction;
    passwords: PasswordHasher;
    tokens: OpaqueTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    issueSession: IssueSession;
  }) {
    this.#transaction = deps.transaction;
    this.#passwords = deps.passwords;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#issueSession = deps.issueSession;
  }

  async execute(input: CompleteSignUpInput): Promise<CompleteSignUpResult> {
    // Security: validated before anything costly, so an oversized password never reaches Argon2.
    const password = PlainPassword.create(input.password);
    const displayName = DisplayName.create(input.displayName);
    const tokenHash = this.#tokens.hashOf(input.token);

    // Security: a cheap check first, so junk, stale or taken-email links never cost an Argon2 run.
    await this.#transaction.asSignupToken(tokenHash, async (repositories) => {
      const request = await repositories.signupRequests.findByHash(tokenHash);
      if (request === null || !request.isUsableAt(this.#clock.now())) {
        throw IdentityErrors.linkInvalid();
      }
      if ((await repositories.lookups.findUserIdByEmail(request.email)) !== null) {
        throw IdentityErrors.accountExists();
      }
    });

    // Security: hashed outside any transaction, so a slow Argon2 run holds no row lock.
    const passwordHash = await this.#passwords.hash(password);
    const userId = UserId.create(this.#ids.newId());

    // One transaction: no user without a used link, and no used link without a user.
    return this.#transaction.asNewUser(userId, tokenHash, async (repositories) => {
      // Security: the row lock makes a second concurrent use of the link wait here, then fail.
      const request = await repositories.signupRequests.findByHashForUpdate(tokenHash);
      if (request === null) {
        throw IdentityErrors.linkInvalid();
      }
      const now = this.#clock.now();
      request.consume(now);

      // Checked again after hashing; a later race is still refused by the unique email index.
      if ((await repositories.lookups.findUserIdByEmail(request.email)) !== null) {
        throw IdentityErrors.accountExists();
      }

      const user = User.registerWithPassword({
        id: userId,
        email: request.email,
        displayName,
        passwordHash,
        securityStamp: this.#ids.newId(),
        now,
      });
      await repositories.users.add(user);
      await repositories.signupRequests.save(request);

      const session = await this.#issueSession.execute({
        userId,
        ip: input.ip,
        userAgent: input.userAgent,
        repositories,
      });
      return { user, session };
    });
  }
}
