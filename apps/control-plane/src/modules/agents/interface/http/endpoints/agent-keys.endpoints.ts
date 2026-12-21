import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import type { EndpointOptions } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";
import { AgentsMessages } from "../messages/agents.messages.ts";
import { AgentKeyResponseDoc } from "../schemas/agent-key.response.ts";
import { CreateAgentKeyRequest } from "../schemas/create-agent-key.request.ts";
import { CreatedAgentKeyResponseDoc } from "../schemas/created-agent-key.response.ts";
import { RevokeAgentKeyRequest } from "../schemas/revoke-agent-key.request.ts";
import { AGENT_ID_PARAM, MANAGE_AGENTS, READ } from "./agents.endpoints.ts";

const KEY_ID_PARAM: ApiParamOptions = {
  name: "keyId",
  schema: { type: "string", pattern: "^key_[0-9a-f-]{36}$" },
};

export const AgentKeysEndpoints = {
  create: {
    access: MANAGE_AGENTS,
    status: HttpStatus.CREATED,
    message: AgentsMessages.KEY_CREATED,
    params: [AGENT_ID_PARAM],
    body: CreateAgentKeyRequest,
    response: CreatedAgentKeyResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.CONFLICT,
      ErrorCodes.KEY_LIMIT,
    ],
  },
  list: {
    access: READ,
    status: HttpStatus.OK,
    message: AgentsMessages.KEYS_RETRIEVED,
    params: [AGENT_ID_PARAM],
    query: PageRequest,
    response: AgentKeyResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  revoke: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: AgentsMessages.KEY_REVOKED,
    params: [KEY_ID_PARAM],
    body: RevokeAgentKeyRequest,
    response: AgentKeyResponseDoc,
    errors: [ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ErrorCodes.CONFLICT],
  },
} as const satisfies Record<string, EndpointOptions>;
