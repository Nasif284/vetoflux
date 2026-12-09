import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { InviteRoleName } from "../../../domain/value-objects/invite-role.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface InviteEmail {
  workspaceId: WorkspaceId;
  toEmail: EmailAddress;
  /** Holds the secret token in the fragment. The adapter encrypts the payload before storing it. */
  inviteUrl: string;
  workspaceName: string;
  inviterName: string;
  role: InviteRoleName;
  /** When the link stops working, so the worker never sends a dead link (spec Q20). */
  expiresAt: Date;
}

export interface InviteEmailOutboxRepository {
  /** Adds a row with the invite link to `email_outbox`, in the caller's transaction. */
  enqueueInviteEmail(email: InviteEmail): Promise<void>;

  /**
   * How many invite emails were queued for this workspace at or after `since`. Counted from the
   * outbox, not from `invites`, so cancelled (deleted) invites still count against the limit
   * (spec Q11).
   */
  countQueuedSince(workspaceId: WorkspaceId, since: Date): Promise<number>;
}
