import type { ActionToken } from "../../../domain/entities/action-token.entity.ts";
import type { TokenHash } from "../../../domain/value-objects/token-hash.value-object.ts";

export interface ActionTokenRepository {
  /**
   * The token with this hash, whatever its state (used, expired), locked until the transaction
   * ends (`SELECT … FOR UPDATE`), so two uses of one link cannot both succeed. Null if none.
   */
  findByHashForUpdate(hash: TokenHash): Promise<ActionToken | null>;

  /** Writes `used_at`, the only column that ever changes on an action token. */
  save(token: ActionToken): Promise<void>;

  /** Inserts a new token row. Rejects if the id or token hash already exists. */
  add(token: ActionToken): Promise<void>;
}
