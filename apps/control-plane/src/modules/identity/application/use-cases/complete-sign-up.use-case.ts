import { DomainError } from "@vetoflux/errors";
import { User } from "../../domain/entities/user.entity.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { PasswordHasher } from "../ports/services/password-hasher.port.ts";
import type { IssueSession, IssuedSession } from "./issue-session.use-case.ts";

export interface CompleteSignUpInput {
  /** The token from the sign-up link. */
  token: string;
  password: string;
  displayName: string;
  ip: string | null;
  userAgent: string | null;
}

export interface CompleteSignUpResult {
  user: User;
  session: IssuedSession;
}

function invalidLink(): DomainError {
  // Security: one message for unknown, used and expired links, so a caller learns nothing more.
  return new DomainError("VF_TOKEN_INVALID", "The link is invalid or has expired.");
}

export class CompleteSignUp {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #passwords: PasswordHasher;
  readonly #tokens: OpaqueTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #issueSession: IssueSession;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    passwords: PasswordHasher;
    tokens: OpaqueTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    issueSession: IssueSession;
  }) {
    this.#lookup = deps.lookup;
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

    // Security: a short check before hashing, so junk or stale links never cost an Argon2 run.
    const isUsable = await this.#transaction.asSignupToken(tokenHash, async (repositories) => {
      const request = await repositories.signupRequests.findByHash(tokenHash);
      return request !== null && request.isUsableAt(this.#clock.now());
    });
    if (!isUsable) {
      throw invalidLink();
    }

    // Security: hashed outside any transaction, so a slow Argon2 run holds no row lock.
    const passwordHash = await this.#passwords.hash(password);
    const userId = UserId.create(this.#ids.newId());

    // One transaction: no user without a used link, and no used link without a user.
    return this.#transaction.asNewUser(userId, tokenHash, async (repositories) => {
      // Security: the row lock makes a second concurrent use of the link wait here, then fail.
      const request = await repositories.signupRequests.findByHashForUpdate(tokenHash);
      if (request === null) {
        throw invalidLink();
      }
      const now = this.#clock.now();
      request.consume(now);

      // A user may have signed up with Google after the link was sent. A user added after this
      // check is still refused by the unique email index in `users.add`.
      if ((await this.#lookup.findUserIdByEmail(request.email)) !== null) {
        throw new DomainError("VF_CONFLICT", "An account with this email already exists.");
      }

      const user = User.registerWithPassword({
        id: userId,
        email: request.email,
        displayName,
        passwordHash,
        securityStamp: this.#ids.newId(),
        now,
      });
      // TODO(docs/specs/s4-sign-in.md step 46): drop once `registerWithPassword` creates a verified user.
      user.markEmailVerified(now);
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
