import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IMemberProfilesPage {
  items: IMemberProfile[];
  totalItems: number;
}

export interface IMemberInviter {
  userId: UserId;
  displayName: string | null;
}

export interface IMemberProfile {
  membershipId: MembershipId;
  userId: UserId;
  email: EmailAddress;
  displayName: string;
  role: Role;
  version: number;
  joinedAt: Date;
  invitedBy: IMemberInviter | null;
}

export interface IMemberProfileRepository {
  list(workspaceId: WorkspaceId, pagination: Pagination): Promise<IMemberProfilesPage>;

  isMemberByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<boolean>;
}
