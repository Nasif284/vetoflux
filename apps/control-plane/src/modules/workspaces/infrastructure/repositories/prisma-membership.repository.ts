import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type {
  IMembershipRepository,
  IMyWorkspacesPage,
} from "../../application/ports/repositories/membership.repository.port.ts";
import type { Membership } from "../../domain/entities/membership.entity.ts";
import type { MembershipId } from "../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../domain/value-objects/role.value-object.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { MembershipMapper } from "./mappers/membership.mapper.ts";
import { WorkspaceMapper } from "./mappers/workspace.mapper.ts";
import { WorkspacesErrors } from "../../domain/errors/workspaces.errors.ts";
import { WorkspaceStatuses } from "../../domain/enums/workspace-status.enum.ts";
import { Roles } from "../../domain/enums/role.enum.ts";

export class PrismaMembershipRepository implements IMembershipRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findRole(workspaceId: string, userId: UserId): Promise<Role | null> {
    let id: WorkspaceId;
    try {
      id = WorkspaceId.create(workspaceId);
    } catch {
      return null;
    }
    const row = await this.#tx.membership.findFirst({
      where: {
        workspaceId: id.value,
        userId: userId.value,
        workspace: { status: WorkspaceStatuses.ACTIVE },
      },
      select: { role: true },
    });
    if (row === null) {
      return null;
    }
    try {
      return Role.create(row.role);
    } catch (error) {
      throw new Error("A stored membership role is not valid.", { cause: error });
    }
  }

  async listForUser(userId: UserId, pagination: Pagination): Promise<IMyWorkspacesPage> {
    const where = { userId: userId.value, workspace: { status: WorkspaceStatuses.ACTIVE } };
    const rows = await this.#tx.membership.findMany({
      where,
      include: { workspace: true },
      orderBy: { workspaceId: "asc" },
      skip: pagination.offset,
      take: pagination.limit,
    });
    const totalItems = await this.#tx.membership.count({ where });
    return {
      items: rows.map((row) => ({
        workspace: WorkspaceMapper.toDomain(row.workspace),
        role: MembershipMapper.toDomain(row).role,
      })),
      totalItems,
    };
  }

  async findById(workspaceId: WorkspaceId, membershipId: MembershipId): Promise<Membership | null> {
    const row = await this.#tx.membership.findFirst({
      where: { id: membershipId.value, workspaceId: workspaceId.value },
    });
    return row === null ? null : MembershipMapper.toDomain(row);
  }

  async findByUser(workspaceId: WorkspaceId, userId: UserId): Promise<Membership | null> {
    const row = await this.#tx.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: workspaceId.value, userId: userId.value } },
    });
    return row === null ? null : MembershipMapper.toDomain(row);
  }

  countOwners(workspaceId: WorkspaceId): Promise<number> {
    return this.#tx.membership.count({
      where: { workspaceId: workspaceId.value, role: Roles.OWNER },
    });
  }

  async add(membership: Membership): Promise<void> {
    await this.#tx.$executeRaw`
      INSERT INTO memberships
        (id, workspace_id, user_id, role, invited_by, created_at, updated_at, version)
      VALUES
        (${membership.id.value}::uuid, ${membership.workspaceId.value}::uuid,
         ${membership.userId.value}::uuid, ${membership.role.value},
         ${membership.invitedBy?.value ?? null}::uuid, ${membership.createdAt}::timestamptz,
         ${membership.updatedAt}::timestamptz, ${membership.version})`;
  }

  async save(membership: Membership): Promise<number> {
    const newVersion = membership.version + 1;
    const result = await this.#tx.membership.updateMany({
      where: {
        id: membership.id.value,
        workspaceId: membership.workspaceId.value,
        version: membership.version,
      },
      data: { role: membership.role.value, updatedAt: membership.updatedAt, version: newVersion },
    });
    if (result.count === 0) {
      throw WorkspacesErrors.membershipChanged();
    }
    return newVersion;
  }

  async remove(membership: Membership): Promise<void> {
    const result = await this.#tx.membership.deleteMany({
      where: { id: membership.id.value, workspaceId: membership.workspaceId.value },
    });
    if (result.count === 0) {
      throw new Error("Membership to remove was not found.");
    }
  }
}
