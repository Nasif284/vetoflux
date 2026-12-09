import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { ActionTokenRepository } from "../../../application/ports/repositories/action-token.repository.port.ts";
import type { ActionToken } from "../../../domain/entities/action-token.entity.ts";
import type { ActionTokenPurpose } from "../../../domain/value-objects/action-token-purpose.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { ActionTokenMapper } from "../mappers/action-token.mapper.ts";

/** Works inside one RLS transaction: it sees and changes only the tokens of `app.user_id`. */
export class PrismaActionTokenRepository implements ActionTokenRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findByHashForUpdate(hash: TokenHash): Promise<ActionToken | null> {
    // Security: the lock makes a second use of the same link wait, then see it as used.
    // Prisma has no FOR UPDATE, so lock first, then read in the same transaction.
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
      // The use case loaded this token in the same transaction, so a missing row is a bug.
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
    await this.#tx.userActionToken.create({ data: ActionTokenMapper.toCreateData(token) });
  }
}
