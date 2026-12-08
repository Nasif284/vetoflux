import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import type { RefreshTokenRepository } from "../repositories/refresh-token.repository.port.ts";

/** The repositories bound to one open transaction. Valid only inside the `work` callback. */
export interface IdentityRepositories {
  refreshTokens: RefreshTokenRepository;
}

export interface IdentityTransaction {
  /**
   * Runs `work` in one database transaction with `app.user_id` set to `userId`.
   * Commits when `work` resolves; rolls back and rethrows when it rejects.
   */
  asUser<T>(userId: UserId, work: (repositories: IdentityRepositories) => Promise<T>): Promise<T>;
}
