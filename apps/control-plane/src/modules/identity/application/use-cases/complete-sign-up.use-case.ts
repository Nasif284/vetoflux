import { IdentityErrors } from "../../domain/errors/identity.errors.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type { IIdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { IOpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { IPasswordHasher } from "../ports/services/password-hasher.port.ts";
import type { IIssueSession } from "../ports/use-cases/issue-session.use-case.port.ts";
import type {
  ICompleteSignUp,
  ICompleteSignUpInput,
  ICompleteSignUpResult,
} from "../ports/use-cases/complete-sign-up.use-case.port.ts";

export class CompleteSignUpUseCase implements ICompleteSignUp {
  readonly #transaction: IIdentityTransaction;
  readonly #passwords: IPasswordHasher;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;
  readonly #issueSession: IIssueSession;

  constructor(deps: {
    transaction: IIdentityTransaction;
    passwords: IPasswordHasher;
    tokens: IOpaqueTokenFactory;
    ids: IIdGenerator;
    clock: IClock;
    issueSession: IIssueSession;
  }) {
    this.#transaction = deps.transaction;
    this.#passwords = deps.passwords;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#issueSession = deps.issueSession;
  }

  async execute(input: ICompleteSignUpInput): Promise<ICompleteSignUpResult> {
    const password = PlainPassword.create(input.password);
    const displayName = DisplayName.create(input.displayName);
    const tokenHash = this.#tokens.hashOf(input.token);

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

    return this.#transaction.asNewUser(userId, tokenHash, async (repositories) => {
      const request = await repositories.signupRequests.findByHashForUpdate(tokenHash);
      if (request === null) {
        throw IdentityErrors.linkInvalid();
      }
      const now = this.#clock.now();
      request.consume(now);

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
