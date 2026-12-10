import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { ActionTokenRepository } from "../repositories/action-token.repository.port.ts";
import type { EmailOutboxRepository } from "../repositories/email-outbox.repository.port.ts";
import type { ExternalLoginRepository } from "../repositories/external-login.repository.port.ts";
import type { IdentityLookupRepository } from "../repositories/identity-lookup.repository.port.ts";
import type { SignupRequestRepository } from "../repositories/signup-request.repository.port.ts";
import type { RefreshTokenRepository } from "../repositories/refresh-token.repository.port.ts";
import type { UserRepository } from "../repositories/user.repository.port.ts";

/** The repositories bound to one open transaction. Valid only inside the `work` callback. */
export interface IdentityRepositories {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  actionTokens: ActionTokenRepository;
  emailOutbox: EmailOutboxRepository;
  externalLogins: ExternalLoginRepository;
}

/**
 * The repositories for starting a sign-up, bound to one open transaction. No user is known yet,
 * so the transaction has no `app.user_id` and the bag holds nothing that reads or writes users.
 */
export interface SignupRepositories {
  signupRequests: SignupRequestRepository;
  emailOutbox: EmailOutboxRepository;
  /** Runs on this transaction's connection, never a second one from the pool. */
  lookups: IdentityLookupRepository;
}

/** The repositories for checking one sign-up link, bound to one open transaction. */
export interface SignupTokenRepositories {
  signupRequests: SignupRequestRepository;
  /** Runs on this transaction's connection, never a second one from the pool. */
  lookups: IdentityLookupRepository;
}

/** Everything `asUser` gives, plus the sign-up request that is creating the user. */
export interface NewUserRepositories extends IdentityRepositories {
  signupRequests: SignupRequestRepository;
  /** Runs on this transaction's connection, never a second one from the pool. */
  lookups: IdentityLookupRepository;
}

export interface IdentityTransaction {
  /**
   * Runs `work` in one database transaction with `app.user_id` set to `userId`.
   * Commits when `work` resolves; rolls back and rethrows when it rejects.
   */
  asUser<T>(userId: UserId, work: (repositories: IdentityRepositories) => Promise<T>): Promise<T>;

  /**
   * Runs `work` in one database transaction with no user setting. Commits when `work` resolves;
   * rolls back and rethrows when it rejects.
   */
  asSignup<T>(work: (repositories: SignupRepositories) => Promise<T>): Promise<T>;

  /**
   * Runs `work` in one database transaction that can see only the sign-up request with this
   * token hash. Commits when `work` resolves; rolls back and rethrows when it rejects.
   */
  asSignupToken<T>(
    tokenHash: TokenHash,
    work: (repositories: SignupTokenRepositories) => Promise<T>,
  ): Promise<T>;

  /**
   * Runs `work` in one database transaction with `app.user_id` set to `userId` (the user being
   * created) and access to the sign-up request with this token hash. Commits when `work`
   * resolves; rolls back and rethrows when it rejects.
   */
  asNewUser<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: NewUserRepositories) => Promise<T>,
  ): Promise<T>;
}
