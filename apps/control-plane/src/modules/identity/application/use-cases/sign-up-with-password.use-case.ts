import { DomainError } from "@vetoflux/errors";
import { ActionToken } from "../../domain/entities/action-token.entity.ts";
import { User } from "../../domain/entities/user.entity.ts";
import { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import { DisplayName } from "../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object.ts";
import { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import type { IdentityLookupRepository } from "../ports/repositories/identity-lookup.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { IdGenerator } from "../ports/services/id-generator.port.ts";
import type { IdentityTransaction } from "../ports/services/identity-transaction.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { PasswordHasher } from "../ports/services/password-hasher.port.ts";
import type { IssueSession, IssuedSession } from "./issue-session.use-case.ts";

export interface SignUpWithPasswordInput {
  email: string;
  password: string;
  displayName: string;
  ip: string | null;
  userAgent: string | null;
}

export interface SignUpWithPasswordResult {
  user: User;
  session: IssuedSession;
}

export interface SignUpWithPasswordSettings {
  /** For example `https://app.vetoflux.dev`, without a trailing slash. */
  dashboardOrigin: string;
  /** For example `/verify-email`. */
  verifyEmailPath: string;
}

export class SignUpWithPassword {
  readonly #lookup: IdentityLookupRepository;
  readonly #transaction: IdentityTransaction;
  readonly #passwords: PasswordHasher;
  readonly #tokens: OpaqueTokenFactory;
  readonly #ids: IdGenerator;
  readonly #clock: Clock;
  readonly #issueSession: IssueSession;
  readonly #settings: SignUpWithPasswordSettings;

  constructor(deps: {
    lookup: IdentityLookupRepository;
    transaction: IdentityTransaction;
    passwords: PasswordHasher;
    tokens: OpaqueTokenFactory;
    ids: IdGenerator;
    clock: Clock;
    issueSession: IssueSession;
    settings: SignUpWithPasswordSettings;
  }) {
    this.#lookup = deps.lookup;
    this.#transaction = deps.transaction;
    this.#passwords = deps.passwords;
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
    this.#issueSession = deps.issueSession;
    this.#settings = deps.settings;
  }

  async execute(input: SignUpWithPasswordInput): Promise<SignUpWithPasswordResult> {
    const email = EmailAddress.create(input.email);
    const displayName = DisplayName.create(input.displayName);
    // Security: validated before hashing, so an oversized password never reaches Argon2.
    const password = PlainPassword.create(input.password);

    // Security: this 409 reveals that the email has an account; accepted in spec §12 Q12.
    // A signup racing this check is still refused by the unique index in `users.add`.
    if ((await this.#lookup.findUserIdByEmail(email)) !== null) {
      throw new DomainError("VF_CONFLICT", "An account with this email already exists.");
    }

    const passwordHash = await this.#passwords.hash(password);
    const now = this.#clock.now();
    const user = User.registerWithPassword({
      id: UserId.create(this.#ids.newId()),
      email,
      displayName,
      passwordHash,
      securityStamp: this.#ids.newId(),
      now,
    });
    const verification = this.#tokens.create();

    // One transaction: if the outbox row or the session fails, no user is left without a way
    // to verify or sign in.
    return this.#transaction.asUser(user.id, async (repositories) => {
      await repositories.users.add(user);
      await repositories.actionTokens.add(
        ActionToken.issue({
          id: this.#ids.newId(),
          userId: user.id,
          purpose: ActionTokenPurpose.create("email_verify"),
          // Security: only the hash is stored; the token itself leaves only inside the email.
          tokenHash: verification.hash,
          requestedIp: input.ip,
          now,
        }),
      );
      await repositories.emailOutbox.enqueueVerificationEmail({
        toEmail: email,
        verifyUrl: this.#verifyUrl(verification.value),
      });
      const session = await this.#issueSession.execute({
        userId: user.id,
        emailVerified: user.isEmailVerified,
        ip: input.ip,
        userAgent: input.userAgent,
        repositories,
      });
      return { user, session };
    });
  }

  #verifyUrl(token: string): string {
    const { dashboardOrigin, verifyEmailPath } = this.#settings;
    return `${dashboardOrigin}${verifyEmailPath}?token=${encodeURIComponent(token)}`;
  }
}
