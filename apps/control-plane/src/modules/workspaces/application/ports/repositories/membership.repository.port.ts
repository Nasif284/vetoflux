import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Membership } from "../../../domain/entities/membership.entity.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** One page of the caller's workspaces and how many there are in all. */
export interface MyWorkspacesPage {
  items: MyWorkspace[];
  totalItems: number;
}

/** One workspace the user belongs to, with the user's role in it. */
export interface MyWorkspace {
  workspace: Workspace;
  role: Role;
}

export interface MembershipRepository {
  /** The user's role, or null. Security: also null unless the workspace is active (spec Q14). */
  findRole(workspaceId: string, userId: UserId): Promise<Role | null>;

  /** One page of the user's memberships in active workspaces, in workspace id order. */
  listForUser(userId: UserId, pagination: Pagination): Promise<MyWorkspacesPage>;

  /** The membership with this id in this workspace, or null when there is none. */
  findById(workspaceId: WorkspaceId, membershipId: MembershipId): Promise<Membership | null>;

  /** The user's membership in the workspace, or null when the user is not a member. */
  findByUser(workspaceId: WorkspaceId, userId: UserId): Promise<Membership | null>;

  /** How many owners the workspace has. Read under the workspace row lock (`lockById`). */
  countOwners(workspaceId: WorkspaceId): Promise<number>;

  /** Inserts a new membership. */
  add(membership: Membership): Promise<void>;

  /** Saves role and version if unchanged, returns the new version; else VF_VERSION_CONFLICT. */
  save(membership: Membership): Promise<number>;

  /** Deletes the membership. Read under the workspace row lock (`lockById`). */
  remove(membership: Membership): Promise<void>;
}
