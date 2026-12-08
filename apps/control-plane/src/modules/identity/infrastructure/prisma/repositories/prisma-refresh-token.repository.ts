import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { RefreshTokenRepository } from "../../../application/ports/repositories/refresh-token.repository.port.ts";
import type { RefreshToken } from "../../../domain/entities/refresh-token.entity.ts";
import type { TokenHash } from "../../../domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import { RefreshTokenMapper } from "../mappers/refresh-token.mapper.ts";

/** Works inside one RLS transaction: it sees and changes only the tokens of `app.user_id`. */
export class PrismaRefreshTokenRepository implements RefreshTokenRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findByHashForUpdate(hash: TokenHash): Promise<RefreshToken | null> {
    // Security: the lock makes a second refresh with the same token wait for this one to commit,
    // and then see the token as replaced (reuse). Prisma has no FOR UPDATE, so lock, then read.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM refresh_tokens WHERE token_hash = ${hash.toBytes()}::bytea FOR UPDATE`;
    const id = locked[0]?.id;
    if (id === undefined) {
      return null;
    }
    const row = await this.#tx.refreshToken.findUnique({ where: { id } });
    return row === null ? null : RefreshTokenMapper.toDomain(row);
  }

  async add(token: RefreshToken): Promise<void> {
    await this.#tx.refreshToken.create({ data: RefreshTokenMapper.toCreateData(token) });
  }

  async save(token: RefreshToken): Promise<void> {
    // Only the two fields that change after issue are written.
    const result = await this.#tx.refreshToken.updateMany({
      where: { id: token.id },
      data: { replacedById: token.replacedById, revokedAt: token.revokedAt },
    });
    if (result.count === 0) {
      // The use case loaded this token in the same transaction, so a missing row is a bug.
      throw new Error("Refresh token to save was not found.");
    }
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
    // revokedAt: null keeps the first revoke time of tokens already revoked.
    await this.#tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async revokeAllForUser(userId: UserId, now: Date): Promise<void> {
    await this.#tx.refreshToken.updateMany({
      where: { userId: userId.value, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}
