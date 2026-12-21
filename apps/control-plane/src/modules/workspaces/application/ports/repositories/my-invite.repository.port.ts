import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";

/** Names are as stored; the caller cleans them before they leave the workspace. */
export interface MyInvite {
  inviteId: InviteId;
  workspaceName: string;
  inviterDisplayName: string | null;
  role: InviteRole;
  expiresAt: Date;
}

export interface MyInvitesPage {
  items: MyInvite[];
  totalItems: number;
}

/** Scoped to the signed-in caller's email; fails if the transaction has no caller. */
export interface MyInviteRepository {
  /** Open, unexpired invites of active workspaces, oldest first. */
  list(pagination: Pagination): Promise<MyInvitesPage>;

  /** Null unless the invite is for the caller's email and open or accepted by the caller. */
  tokenHashFor(inviteId: InviteId): Promise<TokenHash | null>;
}
