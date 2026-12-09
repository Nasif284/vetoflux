import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import type { ActionTokenRepository } from "../repositories/action-token.repository.port.ts";
import type { EmailOutboxRepository } from "../repositories/email-outbox.repository.port.ts";
import type { ExternalLoginRepository } from "../repositories/external-login.repository.port.ts";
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
}
