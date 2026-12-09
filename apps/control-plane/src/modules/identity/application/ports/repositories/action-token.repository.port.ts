import type { ActionToken } from "../../../domain/entities/action-token.entity.ts";
import type { ActionTokenPurpose } from "../../../domain/value-objects/action-token-purpose.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface ActionTokenRepository {
  /**
   * The token with this hash, whatever its state (used, expired), locked until the transaction
   * ends (`SELECT … FOR UPDATE`), so two uses of one link cannot both succeed. Null if none.
   */
  findByHashForUpdate(hash: TokenHash): Promise<ActionToken | null>;

  /** Writes `used_at`, the only column that ever changes on an action token. */
  save(token: ActionToken): Promise<void>;

  /** Sets `used_at = now` on every unused token of this user and purpose, expired or not. */
  markOpenTokensUsed(userId: UserId, purpose: ActionTokenPurpose, now: Date): Promise<void>;

  /** How many tokens of this user and purpose were created at or after `since`, used or not. */
  countCreatedSince(userId: UserId, purpose: ActionTokenPurpose, since: Date): Promise<number>;

  /** Inserts a new token row. Rejects if the id or token hash already exists. */
  add(token: ActionToken): Promise<void>;
}
