import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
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
import {
  PageRequest,
  paginationOf,
} from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  CREATE_AGENT_KEY,
  type ICreateAgentKey,
} from "../../../application/ports/use-cases/create-agent-key.use-case.port.ts";
import {
  LIST_AGENT_KEYS,
  type IListAgentKeys,
} from "../../../application/ports/use-cases/list-agent-keys.use-case.port.ts";
import {
  REVOKE_AGENT_KEY,
  type IRevokeAgentKey,
} from "../../../application/ports/use-cases/revoke-agent-key.use-case.port.ts";
import { AgentKeysEndpoints } from "../endpoints/agent-keys.endpoints.ts";
import { parseAgentId } from "../ids/agent-id.ts";
import { parseAgentKeyId } from "../ids/agent-key-id.ts";
import {
  toAgentKeyPage,
  toAgentKeyResponse,
  toCreatedAgentKeyResponse,
} from "../presenters/agent-key.presenter.ts";
import type { IAgentKeyResponse } from "../schemas/agent-key.response.ts";
import { CreateAgentKeyRequest } from "../schemas/create-agent-key.request.ts";
import type { ICreatedAgentKeyResponse } from "../schemas/created-agent-key.response.ts";
import { RevokeAgentKeyRequest } from "../schemas/revoke-agent-key.request.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("agent-keys")
@Controller("workspaces/:ws")
export class AgentKeysController {
  readonly #createAgentKey: ICreateAgentKey;
  readonly #listAgentKeys: IListAgentKeys;
  readonly #revokeAgentKey: IRevokeAgentKey;

  constructor(
    @Inject(CREATE_AGENT_KEY) createAgentKey: ICreateAgentKey,
    @Inject(LIST_AGENT_KEYS) listAgentKeys: IListAgentKeys,
    @Inject(REVOKE_AGENT_KEY) revokeAgentKey: IRevokeAgentKey,
  ) {
    this.#createAgentKey = createAgentKey;
    this.#listAgentKeys = listAgentKeys;
    this.#revokeAgentKey = revokeAgentKey;
  }

  @Post("agents/:agentId/keys")
  @Endpoint(AgentKeysEndpoints.create)
  async create(
    @Param("agentId") rawAgentId: string,
    @ValidBody(CreateAgentKeyRequest) body: CreateAgentKeyRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<ICreatedAgentKeyResponse> {
    const result = await this.#createAgentKey.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      agentId: parseAgentId(rawAgentId),
      mode: body.mode,
      expiresAt: body.expiresAt === undefined ? undefined : new Date(body.expiresAt),
    });
    return toCreatedAgentKeyResponse(result);
  }

  @Get("agents/:agentId/keys")
  @Endpoint(AgentKeysEndpoints.list)
  async list(
    @Param("agentId") rawAgentId: string,
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IAgentKeyResponse>> {
    const result = await this.#listAgentKeys.execute({
      ...context,
      agentId: parseAgentId(rawAgentId),
      ...paginationOf(query),
    });
    return toAgentKeyPage(result);
  }

  @Post("keys/:keyId/revoke")
  @Endpoint(AgentKeysEndpoints.revoke)
  async revoke(
    @Param("keyId") rawKeyId: string,
    @ValidBody(RevokeAgentKeyRequest) body: RevokeAgentKeyRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IAgentKeyResponse> {
    const result = await this.#revokeAgentKey.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      keyId: parseAgentKeyId(rawKeyId),
      reason: body.reason,
    });
    return toAgentKeyResponse(result);
  }
}
