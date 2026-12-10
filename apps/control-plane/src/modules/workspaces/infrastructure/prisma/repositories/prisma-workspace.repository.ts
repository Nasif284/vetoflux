import { DomainError } from "@vetoflux/errors";
import { isUniqueViolationOf } from "../../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceRepository } from "../../../application/ports/repositories/workspace.repository.port.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceMapper } from "../mappers/workspace.mapper.ts";

const SLUG_UNIQUE_INDEX = "uq_workspaces__slug";

/** Works inside one RLS transaction: it sees only the workspaces its settings allow. */
export class PrismaWorkspaceRepository implements WorkspaceRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async add(workspace: Workspace): Promise<void> {
    try {
      // Raw INSERT naming only the columns s4_app may write: the database sets created_at and
      // the settings defaults. Prisma's create would also read the row back (RETURNING).
      await this.#tx.$executeRaw`
        INSERT INTO workspaces (id, slug, name, status, time_zone, created_by, updated_at)
        VALUES (${workspace.id.value}::uuid, ${workspace.slug.value}, ${workspace.name.value},
                ${workspace.status}, ${workspace.timeZone.value},
                ${workspace.createdBy.value}::uuid, ${workspace.createdAt}::timestamptz)`;
    } catch (error) {
      if (isUniqueViolationOf(error, SLUG_UNIQUE_INDEX)) {
        // Security: no `cause`, so the database's message never reaches a log or a response.
        throw new DomainError("VF_CONFLICT", "This slug is already taken.");
      }
      throw error;
    }
  }

  async findById(id: WorkspaceId): Promise<Workspace | null> {
    const row = await this.#tx.workspace.findUnique({ where: { id: id.value } });
    return row === null ? null : WorkspaceMapper.toDomain(row);
  }

  async lockById(id: WorkspaceId): Promise<Workspace | null> {
    // Prisma has no FOR UPDATE, so lock, then read. The lock is held until the transaction ends.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM workspaces WHERE id = ${id.value}::uuid FOR UPDATE`;
    if (locked.length === 0) {
      return null;
    }
    return this.findById(id);
  }

  async countCreatedBy(userId: UserId): Promise<number> {
    // Security: through a definer function, because row-level security hides a workspace the
    // user created and then left, which would let the cap be bypassed. The function raises for
    // any user but the one in context, and holds a per-user lock until the transaction ends.
    const rows = await this.#tx.$queryRaw<{ count: number }[]>`
      SELECT workspaces_count_created_by(${userId.value}::uuid) AS count`;
    const count = rows[0]?.count;
    if (typeof count !== "number") {
      throw new Error("Workspace count is missing.");
    }
    return count;
  }
}
