import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import { UpstreamsMessages } from "../messages/upstreams.messages.ts";
import { ConnectionTestResponseDoc } from "../schemas/connection-test.response.ts";
import { SyncResultResponseDoc } from "../schemas/sync-result.response.ts";
import { TestUpstreamConnectionRequest } from "../schemas/test-upstream-connection.request.ts";
import { UPSTREAM_ID_PARAM } from "./upstreams.endpoints.ts";

const MANAGE_AGENTS = Access.workspace(WorkspaceActions.MANAGE_AGENTS);

const OUTBOUND_CALL_ERRORS = [
  ErrorCodes.UPSTREAM_UNREACHABLE,
  ErrorCodes.CREDENTIAL_REJECTED,
  ErrorCodes.UPSTREAM_INVALID_RESPONSE,
  ErrorCodes.RATE_LIMITED,
  ErrorCodes.DEPENDENCY_UNAVAILABLE,
] as const;

export const UpstreamConnectionsEndpoints = {
  test: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: UpstreamsMessages.CONNECTION_TESTED,
    body: TestUpstreamConnectionRequest,
    response: ConnectionTestResponseDoc,
    description: "Lists the tools once and saves nothing. Shares its rate limit with sync-tools.",
    errors: [ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ...OUTBOUND_CALL_ERRORS],
  },
  syncTools: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: UpstreamsMessages.TOOLS_SYNCED,
    params: [UPSTREAM_ID_PARAM],
    response: SyncResultResponseDoc,
    description: "Holds every new or changed tool until a person approves its definition.",
    errors: [ErrorCodes.CONFLICT, ErrorCodes.VERSION_CONFLICT, ...OUTBOUND_CALL_ERRORS],
  },
} as const satisfies Record<string, EndpointOptions>;
