import { Controller, Delete, Get, Inject, Param, Patch, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  ARCHIVE_AGENT,
  type IArchiveAgent,
} from "../../../application/ports/use-cases/archive-agent.use-case.port.ts";
import {
  CREATE_AGENT,
  type ICreateAgent,
} from "../../../application/ports/use-cases/create-agent.use-case.port.ts";
import {
  GET_AGENT,
  type IGetAgent,
} from "../../../application/ports/use-cases/get-agent.use-case.port.ts";
import {
  LIST_AGENTS,
  type IListAgents,
} from "../../../application/ports/use-cases/list-agents.use-case.port.ts";
import {
  UPDATE_AGENT,
  type IUpdateAgent,
} from "../../../application/ports/use-cases/update-agent.use-case.port.ts";
import { AgentsEndpoints } from "../endpoints/agents.endpoints.ts";
import { parseAgentId } from "../ids/agent-id.ts";
import {
  toAgentDetailResponse,
  toAgentPage,
  toAgentResponse,
} from "../presenters/agent.presenter.ts";
import type { IAgentDetailResponse } from "../schemas/agent-detail.response.ts";
import type { IAgentResponse } from "../schemas/agent.response.ts";
import { CreateAgentRequest } from "../schemas/create-agent.request.ts";
import { ListAgentsRequest } from "../schemas/list-agents.request.ts";
import { UpdateAgentRequest } from "../schemas/update-agent.request.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("agents")
@Controller("workspaces/:ws/agents")
export class AgentsController {
  readonly #createAgent: ICreateAgent;
  readonly #listAgents: IListAgents;
  readonly #getAgent: IGetAgent;
  readonly #updateAgent: IUpdateAgent;
  readonly #archiveAgent: IArchiveAgent;

  constructor(
    @Inject(CREATE_AGENT) createAgent: ICreateAgent,
    @Inject(LIST_AGENTS) listAgents: IListAgents,
    @Inject(GET_AGENT) getAgent: IGetAgent,
    @Inject(UPDATE_AGENT) updateAgent: IUpdateAgent,
    @Inject(ARCHIVE_AGENT) archiveAgent: IArchiveAgent,
  ) {
    this.#createAgent = createAgent;
    this.#listAgents = listAgents;
    this.#getAgent = getAgent;
    this.#updateAgent = updateAgent;
    this.#archiveAgent = archiveAgent;
  }

  @Post()
  @Endpoint(AgentsEndpoints.create)
  async create(
    @ValidBody(CreateAgentRequest) body: CreateAgentRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IAgentResponse> {
    const result = await this.#createAgent.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      name: body.name,
      description: body.description,
      environment: body.environment,
      dailyBudgetMicros: body.dailyBudgetMicros,
      sessionBudgetMicros: body.sessionBudgetMicros,
      maxIdenticalCalls: body.maxIdenticalCalls,
      loopWindowSeconds: body.loopWindowSeconds,
      maxCallsPerMinute: body.maxCallsPerMinute,
      maxCallsPerDay: body.maxCallsPerDay,
    });
    return toAgentResponse(result);
  }

  @Get()
  @Endpoint(AgentsEndpoints.list)
  async list(
    @ValidQuery(ListAgentsRequest) query: ListAgentsRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IAgentResponse>> {
    const result = await this.#listAgents.execute({
      ...context,
      status: query.status,
      ...paginationOf(query),
    });
    return toAgentPage(result);
  }

  @Get(":agentId")
  @Endpoint(AgentsEndpoints.get)
  async get(
    @Param("agentId") rawAgentId: string,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IAgentDetailResponse> {
    const result = await this.#getAgent.execute({
      ...context,
      agentId: parseAgentId(rawAgentId),
    });
    return toAgentDetailResponse(result);
  }

  @Patch(":agentId")
  @Endpoint(AgentsEndpoints.update)
  async update(
    @Param("agentId") rawAgentId: string,
    @ValidBody(UpdateAgentRequest) body: UpdateAgentRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IAgentResponse> {
    const result = await this.#updateAgent.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      agentId: parseAgentId(rawAgentId),
      version: body.version,
      description: body.description,
      environment: body.environment,
      status: body.status,
      dailyBudgetMicros: body.dailyBudgetMicros,
      sessionBudgetMicros: body.sessionBudgetMicros,
      maxIdenticalCalls: body.maxIdenticalCalls,
      loopWindowSeconds: body.loopWindowSeconds,
      maxCallsPerMinute: body.maxCallsPerMinute,
      maxCallsPerDay: body.maxCallsPerDay,
    });
    return toAgentResponse(result);
  }

  @Delete(":agentId")
  @Endpoint(AgentsEndpoints.archive)
  async archive(
    @Param("agentId") rawAgentId: string,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IAgentResponse> {
    const result = await this.#archiveAgent.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      agentId: parseAgentId(rawAgentId),
    });
    return toAgentResponse(result);
  }
}
