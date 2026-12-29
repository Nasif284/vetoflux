import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IRefreshTokenRepository } from "../../application/ports/repositories/refresh-token.repository.port.ts";
import type { RefreshToken } from "../../domain/entities/refresh-token.entity.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { RefreshTokenMapper } from "./mappers/refresh-token.mapper.ts";

export class PrismaRefreshTokenRepository implements IRefreshTokenRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findByHashForUpdate(hash: TokenHash): Promise<RefreshToken | null> {
    // Security: lock first (no FOR UPDATE in Prisma), so a second refresh waits, then sees reuse.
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
    const result = await this.#tx.refreshToken.updateMany({
      where: { id: token.id },
      data: { replacedById: token.replacedById, revokedAt: token.revokedAt },
    });
    if (result.count === 0) {
      throw new Error("Refresh token to save was not found.");
    }
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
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
