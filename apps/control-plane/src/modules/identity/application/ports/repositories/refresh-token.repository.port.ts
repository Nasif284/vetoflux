import type { RefreshToken } from "../../../domain/entities/refresh-token.entity.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface RefreshTokenRepository {
  /**
   * The token with this hash, locking its row until the transaction ends (`FOR UPDATE`), so two
   * refreshes with one token run one after the other. Null when there is none.
   */
  findByHashForUpdate(hash: TokenHash): Promise<RefreshToken | null>;

  /** Inserts a new token row. Rejects if the id or token hash already exists. */
  add(token: RefreshToken): Promise<void>;

  /** Writes `replacedById` and `revokedAt` of an existing token. */
  save(token: RefreshToken): Promise<void>;

  /** Sets `revokedAt = now` on every token of the family that is not revoked yet. */
  revokeFamily(familyId: string, now: Date): Promise<void>;
}
