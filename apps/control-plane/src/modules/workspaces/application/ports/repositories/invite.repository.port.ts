import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface InviteRepository {
  /**
   * Inserts a new invite (its token hash only, never the token). Fails with `VF_CONFLICT` when
   * the workspace already has an open invite for this email: a unique index guards
   * "one open invite per email", so two concurrent invites cannot both be added.
   */
  add(invite: Invite): Promise<void>;

  /**
   * The workspace's invite for this email that has not been accepted (expired or not), or null.
   * Emails are compared ignoring case, like the citext column.
   */
  findOpenByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<Invite | null>;

  /** Deletes the invite. Invites are short-lived data, so cancel and replace are hard deletes. */
  remove(invite: Invite): Promise<void>;
}
