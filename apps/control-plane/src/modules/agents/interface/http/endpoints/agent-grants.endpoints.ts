import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import type { EndpointOptions } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { AgentsMessages } from "../messages/agents.messages.ts";
import { GrantResponseDoc } from "../schemas/grant.response.ts";
import { SetAgentGrantRequest } from "../schemas/set-agent-grant.request.ts";
import { AGENT_ID_PARAM, MANAGE_AGENTS } from "./agents.endpoints.ts";

const UPSTREAM_ID_PARAM: ApiParamOptions = {
  name: "upstreamId",
  schema: { type: "string", pattern: "^up_[0-9a-f-]{36}$" },
};

export const AgentGrantsEndpoints = {
  set: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: AgentsMessages.GRANT_SET,
    params: [AGENT_ID_PARAM, UPSTREAM_ID_PARAM],
    body: SetAgentGrantRequest,
    response: GrantResponseDoc,
    errors: [ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ErrorCodes.CONFLICT],
  },
  remove: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: AgentsMessages.GRANT_REMOVED,
    params: [AGENT_ID_PARAM, UPSTREAM_ID_PARAM],
    errors: [ErrorCodes.CONFLICT],
  },
} as const satisfies Record<string, EndpointOptions>;
