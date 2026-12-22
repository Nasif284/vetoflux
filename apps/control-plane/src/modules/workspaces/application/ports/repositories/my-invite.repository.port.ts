import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";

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

export interface MyInviteRepository {
  list(pagination: Pagination): Promise<MyInvitesPage>;

  tokenHashFor(inviteId: InviteId): Promise<TokenHash | null>;
}
