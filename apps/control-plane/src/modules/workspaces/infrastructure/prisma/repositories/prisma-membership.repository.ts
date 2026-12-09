import { DomainError } from "@vetoflux/errors";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type {
  MembershipRepository,
  MyWorkspace,
  MyWorkspacesPage,
} from "../../../application/ports/repositories/membership.repository.port.ts";
import type { Membership } from "../../../domain/entities/membership.entity.ts";
import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { MembershipMapper } from "../mappers/membership.mapper.ts";
import { WorkspaceMapper } from "../mappers/workspace.mapper.ts";

/** Works inside one RLS transaction: it sees only the memberships its settings allow. */
export class PrismaMembershipRepository implements MembershipRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findRole(workspaceId: string, userId: UserId): Promise<Role | null> {
    let id: WorkspaceId;
    try {
      id = WorkspaceId.create(workspaceId);
    } catch {
      // Security: a malformed id cannot name any workspace, so it means "not a member" (deny),
      // instead of a uuid cast error from the database.
      return null;
    }
    const row = await this.#tx.membership.findFirst({
      // Security: only while the workspace is active, so a suspended or archived workspace
      // denies every route, its own members included (spec Q14).
      where: { workspaceId: id.value, userId: userId.value, workspace: { status: "active" } },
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

  async listForUser(userId: UserId, page: MyWorkspacesPage): Promise<MyWorkspace[]> {
    const rows = await this.#tx.membership.findMany({
      where: {
        userId: userId.value,
        workspace: { status: "active" },
        ...(page.after === null ? {} : { workspaceId: { gt: page.after.value } }),
      },
      include: { workspace: true },
      orderBy: { workspaceId: "asc" },
      take: page.limit,
    });
    return rows.map((row) => ({
      workspace: WorkspaceMapper.toDomain(row.workspace),
      role: MembershipMapper.toDomain(row).role,
    }));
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
    return this.#tx.membership.count({ where: { workspaceId: workspaceId.value, role: "owner" } });
  }

  async add(membership: Membership): Promise<void> {
    // Raw INSERT without RETURNING, like the workspace: the insert policies alone decide whether
    // the row may exist (owner_at_creation or invite_acceptance).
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
    // Only role and updated_at change after insert; the version check makes a stale write fail.
    const result = await this.#tx.membership.updateMany({
      where: {
        id: membership.id.value,
        workspaceId: membership.workspaceId.value,
        version: membership.version,
      },
      data: { role: membership.role.value, updatedAt: membership.updatedAt, version: newVersion },
    });
    if (result.count === 0) {
      throw new DomainError("VF_VERSION_CONFLICT", "The membership was changed by someone else.");
    }
    return newVersion;
  }

  async remove(membership: Membership): Promise<void> {
    const result = await this.#tx.membership.deleteMany({
      where: { id: membership.id.value, workspaceId: membership.workspaceId.value },
    });
    if (result.count === 0) {
      // The use case loaded this membership under the workspace lock, so a missing row is a bug.
      throw new Error("Membership to remove was not found.");
    }
  }
}
