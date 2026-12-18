import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { SessionResponseDoc } from "../../../../../shared/interface/http/responses/session.response.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";
import { InviteSignUpRequest } from "../schemas/invite-sign-up.request.ts";

export const InviteSignUpEndpoints = {
  signUp: {
    access: Access.PUBLIC,
    status: HttpStatus.CREATED,
    message: WorkspacesMessages.INVITE_SIGN_UP_COMPLETED,
    body: InviteSignUpRequest,
    response: SessionResponseDoc,
    description: "Creates the account, accepts the invite and sets the refresh cookie.",
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.TOKEN_INVALID,
      ErrorCodes.INVITE_EXPIRED,
      ErrorCodes.CONFLICT,
      ErrorCodes.RATE_LIMITED,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
