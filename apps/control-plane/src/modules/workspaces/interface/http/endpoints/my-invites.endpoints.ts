import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";
import { AcceptInviteResponseDoc } from "../schemas/accept-invite.response.ts";
import { MyInviteResponseDoc } from "../schemas/my-invite.response.ts";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";

export const MyInvitesEndpoints = {
  list: {
    access: Access.USER,
    status: HttpStatus.OK,
    message: WorkspacesMessages.MY_INVITES_RETRIEVED,
    query: PageRequest,
    response: MyInviteResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  accept: {
    access: Access.USER,
    status: HttpStatus.OK,
    message: WorkspacesMessages.INVITE_ACCEPTED,
    params: [{ name: "inviteId", schema: { type: "string", pattern: "^inv_[0-9a-f-]{36}$" } }],
    response: AcceptInviteResponseDoc,
    errors: [ErrorCodes.NOT_FOUND, ErrorCodes.INVITE_EXPIRED],
  },
} as const satisfies Record<string, EndpointOptions>;
