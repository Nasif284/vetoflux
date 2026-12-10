import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** One keyset page of a workspace's members (spec Q24). */
export interface MemberProfilesPage {
  /** Only memberships whose id sorts after this one; null for the first page. */
  after: MembershipId | null;
  limit: number;
}

/** One member of a workspace: the membership with the user's email and display name. */
export interface MemberProfile {
  membershipId: MembershipId;
  userId: UserId;
  email: EmailAddress;
  displayName: string;
  role: Role;
  version: number;
  joinedAt: Date;
}

export interface MemberProfileRepository {
  /**
   * The workspace's members, ordered by membership id (UUIDv7, so oldest first), at most
   * `page.limit` of them.
   * Security: `users` rows are visible only to their owner under row-level security, so the
   * adapter reads through a SECURITY DEFINER function that returns rows only for the workspace
   * in the transaction's `app.workspace_id`, and only to one of its members (spec Q12).
   */
  list(workspaceId: WorkspaceId, page: MemberProfilesPage): Promise<MemberProfile[]>;

  /**
   * True when a member of the workspace has this email (compared ignoring case). Read through
   * the same definer function as `list`, for the same reason.
   */
  isMemberByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<boolean>;
}
