import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import type { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** One page of a workspace's open invites and how many there are in all. */
export interface InvitesPage {
  items: Invite[];
  totalItems: number;
}

export interface InviteRepository {
  /** Inserts an invite (hash only); VF_CONFLICT when an open invite for the email exists. */
  add(invite: Invite): Promise<void>;

  /** The workspace's unaccepted invite for this email (case-insensitive), or null. */
  findOpenByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<Invite | null>;

  /** The invite by id, locked FOR UPDATE so a cancel and an accept cannot race; or null. */
  findByIdForUpdate(workspaceId: WorkspaceId, inviteId: InviteId): Promise<Invite | null>;

  /** The invite by token hash, locked FOR UPDATE, accepted ones too; only in `asInviteToken`. */
  findByHashForUpdate(tokenHash: TokenHash): Promise<Invite | null>;

  /** Saves `acceptedAt` and `acceptedBy`; nothing else of an invite ever changes. */
  save(invite: Invite): Promise<void>;

  /** One page of unaccepted invites (expired too), oldest first. */
  listOpen(workspaceId: WorkspaceId, pagination: Pagination): Promise<InvitesPage>;

  /** Deletes the invite. Invites are short-lived data, so cancel and replace are hard deletes. */
  remove(invite: Invite): Promise<void>;

  /** Deletes the unaccepted invites `createdBy` made, so a removed member cannot come back. */
  removeOpenCreatedBy(workspaceId: WorkspaceId, createdBy: UserId): Promise<InviteId[]>;
}
