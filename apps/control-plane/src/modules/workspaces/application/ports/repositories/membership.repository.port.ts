import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Membership } from "../../../domain/entities/membership.entity.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** One keyset page of the caller's workspaces (spec Q24). */
export interface MyWorkspacesPage {
  /** Only workspaces whose id sorts after this one; null for the first page. */
  after: WorkspaceId | null;
  limit: number;
}

/** One workspace the user belongs to, with the user's role in it. */
export interface MyWorkspace {
  workspace: Workspace;
  role: Role;
}

export interface MembershipRepository {
  /**
   * The user's role in the workspace (`workspaceId` is the database UUID, without `ws_`), or null
   * when the user is not a member of it (or RLS hides the row).
   * Security: also null unless the workspace is `active`, so a suspended or archived workspace
   * denies every route, its own members included (spec Q14).
   */
  findRole(workspaceId: string, userId: UserId): Promise<Role | null>;

  /**
   * The user's memberships in active workspaces, ordered by workspace id (UUIDv7, so oldest
   * first), at most `page.limit` of them. Suspended and archived workspaces are left out.
   */
  listForUser(userId: UserId, page: MyWorkspacesPage): Promise<MyWorkspace[]>;

  /** The membership with this id in this workspace, or null when there is none. */
  findById(workspaceId: WorkspaceId, membershipId: MembershipId): Promise<Membership | null>;

  /** The user's membership in the workspace, or null when the user is not a member. */
  findByUser(workspaceId: WorkspaceId, userId: UserId): Promise<Membership | null>;

  /** How many owners the workspace has. Read under the workspace row lock (`lockById`). */
  countOwners(workspaceId: WorkspaceId): Promise<number>;

  /** Inserts a new membership. */
  add(membership: Membership): Promise<void>;

  /**
   * Saves the role and `updatedAt` only if the stored version still equals `membership.version`,
   * and bumps the version. Returns the new version. Fails with `VF_VERSION_CONFLICT` when the
   * stored version differs or the row is gone.
   */
  save(membership: Membership): Promise<number>;

  /** Deletes the membership. Read under the workspace row lock (`lockById`). */
  remove(membership: Membership): Promise<void>;
}
