import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";
import { InvitePreviewResponseDoc } from "../schemas/invite-preview.response.ts";
import { PreviewInviteRequest } from "../schemas/preview-invite.request.ts";

export const InvitePreviewEndpoints = {
  preview: {
    access: Access.PUBLIC,
    status: HttpStatus.OK,
    message: WorkspacesMessages.INVITE_PREVIEWED,
    body: PreviewInviteRequest,
    response: InvitePreviewResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.TOKEN_INVALID,
      ErrorCodes.INVITE_EXPIRED,
      ErrorCodes.RATE_LIMITED,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
