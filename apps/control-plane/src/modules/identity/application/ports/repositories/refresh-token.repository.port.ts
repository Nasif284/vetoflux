import type { RefreshToken } from "../../../domain/entities/refresh-token.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface RefreshTokenRepository {
  findByHashForUpdate(hash: TokenHash): Promise<RefreshToken | null>;

  add(token: RefreshToken): Promise<void>;

  save(token: RefreshToken): Promise<void>;

  revokeFamily(familyId: string, now: Date): Promise<void>;

  /** Revokes every unrevoked refresh token of the user, in every family. */
  revokeAllForUser(userId: UserId, now: Date): Promise<void>;
}
