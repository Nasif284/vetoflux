import type { RefreshTokenRecord } from "../../domain/refresh-token.ts";

/** A refresh token to save. Its hash is stored; the token itself is only in the cookie. */
export interface NewRefreshToken {
  readonly id: string;
  readonly userId: string;
  readonly familyId: string;
  readonly tokenHash: Uint8Array;
  readonly expiresAt: Date;
  readonly createdAt: Date;
  readonly ip: string | null;
  readonly userAgent: string | null;
}

/** Refresh tokens, inside one unit of work. */
export interface RefreshTokenStore {
  /**
   * Finds a token by hash and locks its row until the unit of work ends (`SELECT … FOR
   * UPDATE`), so two refreshes with one token cannot both rotate it.
   */
  findByHashForUpdate(tokenHash: Uint8Array): Promise<RefreshTokenRecord | null>;

  insert(token: NewRefreshToken): Promise<void>;

  /** Records that `id` was rotated into `replacedById`. */
  markReplaced(id: string, replacedById: string): Promise<void>;

  /** Revokes every token in the family not revoked yet. Running it twice changes nothing. */
  revokeFamily(familyId: string, now: Date): Promise<void>;
}
