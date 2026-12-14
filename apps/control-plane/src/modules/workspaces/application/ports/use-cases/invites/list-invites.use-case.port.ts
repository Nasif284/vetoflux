import type { EmailAddress } from "../../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { InviteId } from "../../../../domain/value-objects/invite-id.value-object.ts";
import type { InviteRole } from "../../../../domain/value-objects/invite-role.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../domain/value-objects/workspace-id.value-object.ts";

export interface ListInvitesInput {
  workspaceId: WorkspaceId;
  /** The caller, already checked by the guard for the `manage_members` action. */
  userId: UserId;
  /** 1–100; 50 when not given (spec Q24). */
  limit?: number;
  /** The decoded cursor: the last invite id of the previous page (a UUID, without `inv_`). */
  after?: string;
}

/** One open invite as listed. Never the token hash. */
export interface ListedInvite {
  id: InviteId;
  email: EmailAddress;
  role: InviteRole;
  expiresAt: Date;
  /** True at or after `expiresAt`, so an admin can see which invites to send again. */
  expired: boolean;
  createdAt: Date;
  createdBy: UserId;
}

export interface ListInvitesResult {
  items: ListedInvite[];
  /** The last listed invite id when more may follow; null on the last page. */
  nextCursor: string | null;
}

export interface ListInvites {
  execute(input: ListInvitesInput): Promise<ListInvitesResult>;
}

export const LIST_INVITES = Symbol("ListInvites");
