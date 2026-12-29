import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IActionTokenRepository } from "../../application/ports/repositories/action-token.repository.port.ts";
import type { ActionToken } from "../../domain/entities/action-token.entity.ts";
import type { ActionTokenPurpose } from "../../domain/value-objects/action-token-purpose.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { ActionTokenMapper } from "./mappers/action-token.mapper.ts";

export class PrismaActionTokenRepository implements IActionTokenRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findByHash(hash: TokenHash): Promise<ActionToken | null> {
    const row = await this.#tx.userActionToken.findUnique({
      where: { tokenHash: new Uint8Array(hash.toBytes()) },
    });
    return row === null ? null : ActionTokenMapper.toDomain(row);
  }

  async findByHashForUpdate(hash: TokenHash): Promise<ActionToken | null> {
    // Security: lock first (Prisma has no FOR UPDATE), so a second use of the link sees it used.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM user_action_tokens WHERE token_hash = ${hash.toBytes()}::bytea FOR UPDATE`;
    const id = locked[0]?.id;
    if (id === undefined) {
      return null;
    }
    const row = await this.#tx.userActionToken.findUnique({ where: { id } });
    return row === null ? null : ActionTokenMapper.toDomain(row);
  }

  async save(token: ActionToken): Promise<void> {
    const result = await this.#tx.userActionToken.updateMany({
      where: { id: token.id },
      data: { usedAt: token.usedAt },
    });
    if (result.count === 0) {
      throw new Error("Action token to save was not found.");
    }
  }

  async markOpenTokensUsed(userId: UserId, purpose: ActionTokenPurpose, now: Date): Promise<void> {
    await this.#tx.userActionToken.updateMany({
      where: { userId: userId.value, purpose: purpose.value, usedAt: null },
      data: { usedAt: now },
    });
  }

  countCreatedSince(userId: UserId, purpose: ActionTokenPurpose, since: Date): Promise<number> {
    return this.#tx.userActionToken.count({
      where: { userId: userId.value, purpose: purpose.value, createdAt: { gte: since } },
    });
  }

  async add(token: ActionToken): Promise<void> {
    // Raw INSERT of only s4_app's granted columns; Prisma would name every column.
    const row = ActionTokenMapper.toInsertRow(token);
    await this.#tx.$executeRaw`
      INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, requested_ip)
      VALUES (${row.id}::uuid, ${row.userId}::uuid, ${row.purpose}, ${row.tokenHash}::bytea,
              ${row.expiresAt}::timestamptz, ${row.requestedIp}::inet)`;
  }
}
