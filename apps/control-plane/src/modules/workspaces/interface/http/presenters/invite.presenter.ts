import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { AcceptInviteResult } from "../../../application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import type { CreateInviteResult } from "../../../application/ports/use-cases/invites/create-invite.use-case.port.ts";
import type {
  ListedInvite,
  ListInvitesResult,
} from "../../../application/ports/use-cases/invites/list-invites.use-case.port.ts";
import { toPublicInviteId } from "../ids/invite-id.ts";
import type { AcceptInviteResponse } from "../schemas/accept-invite.response.ts";
import type { InviteResponse } from "../schemas/invite.response.ts";
import { toPublicUserId } from "./member.presenter.ts";
import { toPublicWorkspaceId } from "./workspace.presenter.ts";

// Security: fields listed one by one, so the invite's token hash never reaches a response.
export function toInviteResponse(invite: ListedInvite): InviteResponse {
  return {
    id: toPublicInviteId(invite.id.value),
    email: invite.email.value,
    role: invite.role.value,
    expires_at: invite.expiresAt.toISOString(),
    expired: invite.expired,
    created_at: invite.createdAt.toISOString(),
    created_by: toPublicUserId(invite.createdBy.value),
  };
}

// The first answer and an Idempotency-Key replay both pass here, so they match.
export function toCreatedInviteResponse(result: CreateInviteResult): InviteResponse {
  return {
    id: toPublicInviteId(result.id),
    email: result.email,
    role: result.role,
    expires_at: result.expiresAt,
    expired: false,
    created_at: result.createdAt,
    created_by: toPublicUserId(result.createdBy),
  };
}

export function toInvitePage(result: ListInvitesResult): Page<InviteResponse> {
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

export function toAcceptInviteResponse(result: AcceptInviteResult): AcceptInviteResponse {
  return {
    workspace_id: toPublicWorkspaceId(result.workspaceId),
    role: result.role,
  };
}
