import { Controller, Get, Inject, Param, Patch, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  GET_TOOL,
  type GetTool,
} from "../../../application/ports/use-cases/tools/get-tool.use-case.port.ts";
import {
  LIST_TOOLS,
  type ListTools,
} from "../../../application/ports/use-cases/tools/list-tools.use-case.port.ts";
import {
  UPDATE_TOOL,
  type UpdateTool,
} from "../../../application/ports/use-cases/tools/update-tool.use-case.port.ts";
import { ToolsEndpoints } from "../endpoints/tools.endpoints.ts";
import { parseToolId } from "../ids/tool-id.ts";
import { parseUpstreamId } from "../ids/upstream-id.ts";
import { toToolDetailResponse, toToolPage, toToolResponse } from "../presenters/tool.presenter.ts";
import { ListToolsRequest } from "../schemas/list-tools.request.ts";
import type { ToolDetailResponse } from "../schemas/tool-detail.response.ts";
import type { ToolResponse } from "../schemas/tool.response.ts";
import { UpdateToolRequest } from "../schemas/update-tool.request.ts";

interface ClientRequest {
  ip: string;
}

@ApiTags("tools")
@Controller("workspaces/:ws/tools")
export class ToolsController {
  readonly #listTools: ListTools;
  readonly #getTool: GetTool;
  readonly #updateTool: UpdateTool;

  constructor(
    @Inject(LIST_TOOLS) listTools: ListTools,
    @Inject(GET_TOOL) getTool: GetTool,
    @Inject(UPDATE_TOOL) updateTool: UpdateTool,
  ) {
    this.#listTools = listTools;
    this.#getTool = getTool;
    this.#updateTool = updateTool;
  }

  @Get()
  @Endpoint(ToolsEndpoints.list)
  async list(
    @ValidQuery(ListToolsRequest) query: ListToolsRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<Page<ToolResponse>> {
    const result = await this.#listTools.execute({
      ...context,
      upstreamId: query.upstreamId === undefined ? undefined : parseUpstreamId(query.upstreamId),
      status: query.status,
      ...paginationOf(query),
    });
    return toToolPage(result);
  }

  @Get(":toolId")
  @Endpoint(ToolsEndpoints.get)
  async get(
    @Param("toolId") rawToolId: string,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<ToolDetailResponse> {
    const result = await this.#getTool.execute({ ...context, toolId: parseToolId(rawToolId) });
    return toToolDetailResponse(result);
  }

  @Patch(":toolId")
  @Endpoint(ToolsEndpoints.update)
  async update(
    @Param("toolId") rawToolId: string,
    @ValidBody(UpdateToolRequest) body: UpdateToolRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<ToolResponse> {
    const result = await this.#updateTool.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      toolId: parseToolId(rawToolId),
      version: body.version,
      labels: {
        readsPrivate: body.readsPrivate,
        readsUntrusted: body.readsUntrusted,
        sendsExternal: body.sendsExternal,
        writesData: body.writesData,
        canReceivePii: body.canReceivePii,
      },
      status: body.status,
    });
    return toToolResponse(result);
  }
}
