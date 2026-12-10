import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import type { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** One keyset page of a workspace's open invites (spec Q24). */
export interface InvitesPage {
  /** Only invites whose id sorts after this one; null for the first page. */
  after: InviteId | null;
  limit: number;
}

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

  /**
   * The invite with this id in this workspace, locked (`FOR UPDATE`) until the transaction ends,
   * or null when there is none. The lock stops a cancel and an accept of one invite racing.
   */
  findByIdForUpdate(workspaceId: WorkspaceId, inviteId: InviteId): Promise<Invite | null>;

  /**
   * The invite with this token hash, locked (`FOR UPDATE`) until the transaction ends, or null
   * when there is none. Accepted invites are returned too, so a second accept is refused by the
   * entity. Runs only in `asInviteToken`, where row-level security shows that one invite.
   */
  findByHashForUpdate(tokenHash: TokenHash): Promise<Invite | null>;

  /** Saves `acceptedAt` and `acceptedBy`; nothing else of an invite ever changes. */
  save(invite: Invite): Promise<void>;

  /**
   * The workspace's invites that have not been accepted, expired ones included, ordered by id
   * (UUIDv7, so oldest first), at most `page.limit` of them.
   */
  listOpen(workspaceId: WorkspaceId, page: InvitesPage): Promise<Invite[]>;

  /** Deletes the invite. Invites are short-lived data, so cancel and replace are hard deletes. */
  remove(invite: Invite): Promise<void>;

  /**
   * Deletes the workspace's invites that `createdBy` created and nobody has accepted (expired
   * ones included) and returns their ids. Used when that member is removed or loses the right
   * to manage members, so an invite they left behind cannot bring them back.
   */
  removeOpenCreatedBy(workspaceId: WorkspaceId, createdBy: UserId): Promise<InviteId[]>;
}
