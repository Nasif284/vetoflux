import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { type InviteRoleName } from "../../../domain/enums/invite-role.enum.ts";

export interface IInviteEmail {
  workspaceId: WorkspaceId;
  toEmail: EmailAddress;
  inviteUrl: string;
  workspaceName: string;
  inviterName: string;
  role: InviteRoleName;
  expiresAt: Date;
}

export interface IInviteEmailOutboxRepository {
  enqueueInviteEmail(email: IInviteEmail): Promise<void>;

  countQueuedSince(workspaceId: WorkspaceId, since: Date): Promise<number>;
}
