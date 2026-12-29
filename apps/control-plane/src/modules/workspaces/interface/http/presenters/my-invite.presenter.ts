import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { IMyInvite } from "../../../application/ports/repositories/my-invite.repository.port.ts";
import type { IListMyInvitesResult } from "../../../application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { toPublicInviteId } from "../ids/invite-id.ts";
import type { IMyInviteResponse } from "../schemas/my-invite.response.ts";

export function toMyInviteResponse(invite: IMyInvite): IMyInviteResponse {
  return {
    id: toPublicInviteId(invite.inviteId.value),
    workspaceName: invite.workspaceName,
    inviterDisplayName: invite.inviterDisplayName,
    role: invite.role.value,
    expiresAt: invite.expiresAt.toISOString(),
  };
}

export function toMyInvitePage(result: IListMyInvitesResult): IPage<IMyInviteResponse> {
  return {
    data: result.items.map(toMyInviteResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}
