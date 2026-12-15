import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { AcceptInviteRequest } from "../schemas/accept-invite.request.ts";
import { AcceptInviteResponseDoc } from "../schemas/accept-invite.response.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";

// Security: signed in, not public: the invite is checked against the account's email (Q5).
export const InviteAcceptanceEndpoints = {
  accept: {
    access: Access.USER,
    status: HttpStatus.OK,
    message: WorkspacesMessages.INVITE_ACCEPTED,
    body: AcceptInviteRequest,
    response: AcceptInviteResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.TOKEN_INVALID,
      ErrorCodes.INVITE_EXPIRED,
      ErrorCodes.FORBIDDEN,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
