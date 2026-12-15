import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../domain/enums/workspace-action.enum.ts";
import { IDEMPOTENCY_KEY_HEADER } from "../idempotency/idempotency-key.ts";
import { CreateInviteRequest } from "../schemas/create-invite.request.ts";
import { InvitePageResponseDoc } from "../schemas/invite-page.response.ts";
import { InviteResponseDoc } from "../schemas/invite.response.ts";
import { ListInvitesRequest } from "../schemas/list-invites.request.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";

// Every invite route needs manage_members, listing included.
const MANAGE_MEMBERS = Access.workspace(WorkspaceActions.MANAGE_MEMBERS);

export const InvitesEndpoints = {
  list: {
    access: MANAGE_MEMBERS,
    status: HttpStatus.OK,
    message: WorkspacesMessages.INVITES_RETRIEVED,
    query: ListInvitesRequest,
    response: InvitePageResponseDoc,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  create: {
    access: MANAGE_MEMBERS,
    status: HttpStatus.CREATED,
    message: WorkspacesMessages.INVITE_CREATED,
    body: CreateInviteRequest,
    headers: [IDEMPOTENCY_KEY_HEADER],
    response: InviteResponseDoc,
    description: "The invite email is queued.",
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.CONFLICT,
      ErrorCodes.RATE_LIMITED,
    ],
  },
  cancel: {
    access: MANAGE_MEMBERS,
    status: HttpStatus.OK,
    message: WorkspacesMessages.INVITE_CANCELLED,
    params: [{ name: "invite_id", schema: { type: "string", pattern: "^inv_[0-9a-f-]{36}$" } }],
    errors: [ErrorCodes.CONFLICT],
  },
} as const satisfies Record<string, EndpointOptions>;
