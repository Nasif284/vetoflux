import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { IAcceptInviteResult } from "../../../application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import type { ICreateInviteResult } from "../../../application/ports/use-cases/invites/create-invite.use-case.port.ts";
import type {
  IListedInvite,
  IListInvitesResult,
} from "../../../application/ports/use-cases/invites/list-invites.use-case.port.ts";
import { toPublicInviteId } from "../ids/invite-id.ts";
import type { IAcceptInviteResponse } from "../schemas/accept-invite.response.ts";
import type { IInviteResponse } from "../schemas/invite.response.ts";
import { toPublicUserId } from "./member.presenter.ts";
import { toPublicWorkspaceId } from "./workspace.presenter.ts";

export function toInviteResponse(invite: IListedInvite): IInviteResponse {
  return {
    id: toPublicInviteId(invite.id.value),
    email: invite.email.value,
    role: invite.role.value,
    expiresAt: invite.expiresAt.toISOString(),
    expired: invite.expired,
    createdAt: invite.createdAt.toISOString(),
    createdBy: toPublicUserId(invite.createdBy.value),
  };
}

export function toCreatedInviteResponse(result: ICreateInviteResult): IInviteResponse {
  return {
    id: toPublicInviteId(result.id),
    email: result.email,
    role: result.role,
    expiresAt: result.expiresAt,
    expired: false,
    createdAt: result.createdAt,
    createdBy: toPublicUserId(result.createdBy),
  };
}

export function toInvitePage(result: IListInvitesResult): IPage<IInviteResponse> {
  return {
    data: result.items.map(toInviteResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}

export function toAcceptInviteResponse(result: IAcceptInviteResult): IAcceptInviteResponse {
  return {
    workspaceId: toPublicWorkspaceId(result.workspaceId),
    role: result.role,
  };
}
