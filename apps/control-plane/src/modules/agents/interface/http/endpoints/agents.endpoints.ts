import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import { AgentsMessages } from "../messages/agents.messages.ts";
import { AgentDetailResponseDoc } from "../schemas/agent-detail.response.ts";
import { AgentResponseDoc } from "../schemas/agent.response.ts";
import { CreateAgentRequest } from "../schemas/create-agent.request.ts";
import { ListAgentsRequest } from "../schemas/list-agents.request.ts";
import { UpdateAgentRequest } from "../schemas/update-agent.request.ts";

export const AGENT_ID_PARAM: ApiParamOptions = {
  name: "agentId",
  schema: { type: "string", pattern: "^agt_[0-9a-f-]{36}$" },
};

export const READ = Access.workspace(WorkspaceActions.READ);
export const MANAGE_AGENTS = Access.workspace(WorkspaceActions.MANAGE_AGENTS);

export const AgentsEndpoints = {
  create: {
    access: MANAGE_AGENTS,
    status: HttpStatus.CREATED,
    message: AgentsMessages.AGENT_CREATED,
    body: CreateAgentRequest,
    response: AgentResponseDoc,
    errors: [ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ErrorCodes.CONFLICT],
  },
  list: {
    access: READ,
    status: HttpStatus.OK,
    message: AgentsMessages.AGENTS_RETRIEVED,
    query: ListAgentsRequest,
    response: AgentResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  get: {
    access: READ,
    status: HttpStatus.OK,
    message: AgentsMessages.AGENT_RETRIEVED,
    params: [AGENT_ID_PARAM],
    response: AgentDetailResponseDoc,
  },
  update: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: AgentsMessages.AGENT_UPDATED,
    params: [AGENT_ID_PARAM],
    body: UpdateAgentRequest,
    response: AgentResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.CONFLICT,
      ErrorCodes.VERSION_CONFLICT,
    ],
  },
  archive: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: AgentsMessages.AGENT_ARCHIVED,
    params: [AGENT_ID_PARAM],
    response: AgentResponseDoc,
    errors: [ErrorCodes.CONFLICT],
  },
} as const satisfies Record<string, EndpointOptions>;
