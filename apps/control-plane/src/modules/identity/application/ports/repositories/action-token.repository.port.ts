import type { ActionToken } from "../../../domain/entities/action-token.entity.ts";
import type { ActionTokenPurpose } from "../../../domain/value-objects/action-token-purpose.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface ActionTokenRepository {
  /** Reads without a lock; returns used and expired tokens too. */
  findByHash(hash: TokenHash): Promise<ActionToken | null>;

  /** Locks the row; finds only unused tokens (a used one is hidden from FOR UPDATE). */
  findByHashForUpdate(hash: TokenHash): Promise<ActionToken | null>;

  save(token: ActionToken): Promise<void>;

  markOpenTokensUsed(userId: UserId, purpose: ActionTokenPurpose, now: Date): Promise<void>;

  countCreatedSince(userId: UserId, purpose: ActionTokenPurpose, since: Date): Promise<number>;

  add(token: ActionToken): Promise<void>;
}
