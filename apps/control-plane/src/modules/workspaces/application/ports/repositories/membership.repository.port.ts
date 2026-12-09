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

  /** Inserts a new membership. */
  add(membership: Membership): Promise<void>;
}
