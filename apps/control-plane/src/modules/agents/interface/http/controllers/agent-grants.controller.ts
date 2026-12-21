import { Controller, Delete, Inject, Param, Put, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import {
  REMOVE_AGENT_GRANT,
  type RemoveAgentGrant,
} from "../../../application/ports/use-cases/remove-agent-grant.use-case.port.ts";
import {
  SET_AGENT_GRANT,
  type SetAgentGrant,
} from "../../../application/ports/use-cases/set-agent-grant.use-case.port.ts";
import { AgentGrantsEndpoints } from "../endpoints/agent-grants.endpoints.ts";
import { parseAgentId } from "../ids/agent-id.ts";
import { parseUpstreamId } from "../ids/upstream-id.ts";
import { toGrantResponse } from "../presenters/grant.presenter.ts";
import type { GrantResponse } from "../schemas/grant.response.ts";
import { SetAgentGrantRequest } from "../schemas/set-agent-grant.request.ts";

interface ClientRequest {
  ip: string;
}

@ApiTags("agent-grants")
@Controller("workspaces/:ws/agents/:agentId/grants")
export class AgentGrantsController {
  readonly #setAgentGrant: SetAgentGrant;
  readonly #removeAgentGrant: RemoveAgentGrant;

  constructor(
    @Inject(SET_AGENT_GRANT) setAgentGrant: SetAgentGrant,
    @Inject(REMOVE_AGENT_GRANT) removeAgentGrant: RemoveAgentGrant,
  ) {
    this.#setAgentGrant = setAgentGrant;
    this.#removeAgentGrant = removeAgentGrant;
  }

  @Put(":upstreamId")
  @Endpoint(AgentGrantsEndpoints.set)
  async set(
    @Param("agentId") rawAgentId: string,
    @Param("upstreamId") rawUpstreamId: string,
    @ValidBody(SetAgentGrantRequest) body: SetAgentGrantRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<GrantResponse> {
    const result = await this.#setAgentGrant.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      agentId: parseAgentId(rawAgentId),
      upstreamId: parseUpstreamId(rawUpstreamId),
      toolScope: body.toolScope,
      allowedToolNames: body.allowedToolNames,
      allowedModels: body.allowedModels,
      maxOutputTokens: body.maxOutputTokens,
    });
    return toGrantResponse(result);
  }

  @Delete(":upstreamId")
  @Endpoint(AgentGrantsEndpoints.remove)
  async remove(
    @Param("agentId") rawAgentId: string,
    @Param("upstreamId") rawUpstreamId: string,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<void> {
    await this.#removeAgentGrant.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      agentId: parseAgentId(rawAgentId),
      upstreamId: parseUpstreamId(rawUpstreamId),
    });
  }
}
