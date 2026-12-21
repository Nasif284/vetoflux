import type { PageInfo } from "../../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { EmailAddress } from "../../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { InviteId } from "../../../../domain/value-objects/invite-id.value-object.ts";
import type { InviteRole } from "../../../../domain/value-objects/invite-role.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface ListInvitesInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  page?: number;
  limit?: number;
}

export interface ListedInvite {
  id: InviteId;
  email: EmailAddress;
  role: InviteRole;
  expiresAt: Date;
  expired: boolean;
  createdAt: Date;
  createdBy: UserId;
}

export interface ListInvitesResult extends PageInfo {
  items: ListedInvite[];
}

export interface ListInvites {
  execute(input: ListInvitesInput): Promise<ListInvitesResult>;
}

export const LIST_INVITES = Symbol("ListInvites");
