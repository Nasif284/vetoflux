import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Membership } from "../../../domain/entities/membership.entity.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IMyWorkspacesPage {
  items: IMyWorkspace[];
  totalItems: number;
}

export interface IMyWorkspace {
  workspace: Workspace;
  role: Role;
}

export interface IMembershipRepository {
  findRole(workspaceId: string, userId: UserId): Promise<Role | null>;

  listForUser(userId: UserId, pagination: Pagination): Promise<IMyWorkspacesPage>;

  findById(workspaceId: WorkspaceId, membershipId: MembershipId): Promise<Membership | null>;

  findByUser(workspaceId: WorkspaceId, userId: UserId): Promise<Membership | null>;

  countOwners(workspaceId: WorkspaceId): Promise<number>;

  add(membership: Membership): Promise<void>;

  save(membership: Membership): Promise<number>;

  remove(membership: Membership): Promise<void>;
}
