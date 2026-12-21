import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface MemberProfilesPage {
  items: MemberProfile[];
  totalItems: number;
}

/** `displayName` is null when the inviter is no longer a member of this workspace. */
export interface MemberInviter {
  userId: UserId;
  displayName: string | null;
}

export interface MemberProfile {
  membershipId: MembershipId;
  userId: UserId;
  email: EmailAddress;
  displayName: string;
  role: Role;
  version: number;
  joinedAt: Date;
  /** Null for the workspace creator's owner row. */
  invitedBy: MemberInviter | null;
}

export interface MemberProfileRepository {
  list(workspaceId: WorkspaceId, pagination: Pagination): Promise<MemberProfilesPage>;

  isMemberByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<boolean>;
}
