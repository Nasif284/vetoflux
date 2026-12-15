import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** One page of a workspace's members and how many there are in all. */
export interface MemberProfilesPage {
  items: MemberProfile[];
  totalItems: number;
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
  /** One page of members, oldest first. Security: read through a definer function (Q12). */
  list(workspaceId: WorkspaceId, pagination: Pagination): Promise<MemberProfilesPage>;

  /** True when a member has this email (case-insensitive), through the same definer function. */
  isMemberByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<boolean>;
}
