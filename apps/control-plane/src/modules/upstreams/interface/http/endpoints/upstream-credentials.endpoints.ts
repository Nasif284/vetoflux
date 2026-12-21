import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import { UpstreamsMessages } from "../messages/upstreams.messages.ts";
import { RotateUpstreamCredentialRequest } from "../schemas/rotate-upstream-credential.request.ts";
import { UpstreamResponseDoc } from "../schemas/upstream.response.ts";
import { UPSTREAM_ID_PARAM } from "./upstreams.endpoints.ts";

export const UpstreamCredentialsEndpoints = {
  rotate: {
    access: Access.workspace(WorkspaceActions.MANAGE_AGENTS),
    status: HttpStatus.CREATED,
    message: UpstreamsMessages.CREDENTIAL_ROTATED,
    params: [UPSTREAM_ID_PARAM],
    body: RotateUpstreamCredentialRequest,
    response: UpstreamResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.CONFLICT,
      ErrorCodes.VERSION_CONFLICT,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
