import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import type { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface InvitesPage {
  items: Invite[];
  totalItems: number;
}

export interface InviteRepository {
  add(invite: Invite): Promise<void>;

  findOpenByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<Invite | null>;

  findByIdForUpdate(workspaceId: WorkspaceId, inviteId: InviteId): Promise<Invite | null>;

  findByHashForUpdate(tokenHash: TokenHash): Promise<Invite | null>;

  /** No lock; finds accepted invites too. */
  findByHash(tokenHash: TokenHash): Promise<Invite | null>;

  save(invite: Invite): Promise<void>;

  listOpen(workspaceId: WorkspaceId, pagination: Pagination): Promise<InvitesPage>;

  remove(invite: Invite): Promise<void>;

  removeOpenCreatedBy(workspaceId: WorkspaceId, createdBy: UserId): Promise<InviteId[]>;
}
