import { DomainError } from "@vetoflux/errors";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { UserRepository } from "../../../application/ports/repositories/user.repository.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { UserMapper } from "../mappers/user.mapper.ts";
import { isUniqueViolationOf } from "../../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";

const EMAIL_UNIQUE_INDEX = "uq_users__email";

/** Works inside one RLS transaction: it sees and changes only the user in `app.user_id`. */
export class PrismaUserRepository implements UserRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findById(id: UserId): Promise<User | null> {
    const row = await this.#tx.user.findUnique({ where: { id: id.value } });
    return row === null ? null : UserMapper.toDomain(row);
  }

  async findByIdForUpdate(id: UserId): Promise<User | null> {
    // Prisma has no FOR UPDATE: lock the row first, then read it in the same transaction.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE id = ${id.value}::uuid FOR UPDATE`;
    if (locked.length === 0) {
      return null;
    }
    return this.findById(id);
  }

  async add(user: User): Promise<void> {
    try {
      await this.#tx.user.create({ data: UserMapper.toCreateData(user) });
    } catch (error) {
      // Only the email index means "already registered"; any other failure is a server fault.
      if (isUniqueViolationOf(error, EMAIL_UNIQUE_INDEX)) {
        // Security: no `cause`, because the driver's error text holds the email.
        throw new DomainError("VF_CONFLICT", "An account with this email exists.");
      }
      throw error;
    }
  }

  async save(user: User): Promise<void> {
    // Optimistic lock: updates only the version that was loaded. Zero rows means another request
    // changed it first, or RLS hides the row.
    const result = await this.#tx.user.updateMany({
      where: { id: user.id.value, version: user.version },
      data: { ...UserMapper.toUpdateData(user), version: { increment: 1 } },
    });
    if (result.count === 0) {
      throw new DomainError("VF_VERSION_CONFLICT", "The user changed meanwhile.");
    }
  }
}
