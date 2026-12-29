import { Controller, Get, Inject, Param, Patch, Req } from "@nestjs/common";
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
  GET_TOOL,
  type IGetTool,
} from "../../../application/ports/use-cases/tools/get-tool.use-case.port.ts";
import {
  LIST_TOOLS,
  type IListTools,
} from "../../../application/ports/use-cases/tools/list-tools.use-case.port.ts";
import {
  UPDATE_TOOL,
  type IUpdateTool,
} from "../../../application/ports/use-cases/tools/update-tool.use-case.port.ts";
import { ToolsEndpoints } from "../endpoints/tools.endpoints.ts";
import { parseToolId } from "../ids/tool-id.ts";
import { parseUpstreamId } from "../ids/upstream-id.ts";
import { toToolDetailResponse, toToolPage, toToolResponse } from "../presenters/tool.presenter.ts";
import { ListToolsRequest } from "../schemas/list-tools.request.ts";
import type { IToolDetailResponse } from "../schemas/tool-detail.response.ts";
import type { IToolResponse } from "../schemas/tool.response.ts";
import { UpdateToolRequest } from "../schemas/update-tool.request.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("tools")
@Controller("workspaces/:ws/tools")
export class ToolsController {
  readonly #listTools: IListTools;
  readonly #getTool: IGetTool;
  readonly #updateTool: IUpdateTool;

  constructor(
    @Inject(LIST_TOOLS) listTools: IListTools,
    @Inject(GET_TOOL) getTool: IGetTool,
    @Inject(UPDATE_TOOL) updateTool: IUpdateTool,
  ) {
    this.#listTools = listTools;
    this.#getTool = getTool;
    this.#updateTool = updateTool;
  }

  @Get()
  @Endpoint(ToolsEndpoints.list)
  async list(
    @ValidQuery(ListToolsRequest) query: ListToolsRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IToolResponse>> {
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
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IToolDetailResponse> {
    const result = await this.#getTool.execute({ ...context, toolId: parseToolId(rawToolId) });
    return toToolDetailResponse(result);
  }

  @Patch(":toolId")
  @Endpoint(ToolsEndpoints.update)
  async update(
    @Param("toolId") rawToolId: string,
    @ValidBody(UpdateToolRequest) body: UpdateToolRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IToolResponse> {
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
