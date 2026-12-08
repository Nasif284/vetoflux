import type { RefreshToken } from "../../../domain/entities/refresh-token.entity.ts";

export interface RefreshTokenRepository {
  /** Inserts a new token row. Rejects if the id or token hash already exists. */
  add(token: RefreshToken): Promise<void>;
}
