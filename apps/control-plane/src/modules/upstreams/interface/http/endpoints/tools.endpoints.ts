import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import { UpstreamsMessages } from "../messages/upstreams.messages.ts";
import { ListToolsRequest } from "../schemas/list-tools.request.ts";
import { ToolDetailResponseDoc } from "../schemas/tool-detail.response.ts";
import { ToolResponseDoc } from "../schemas/tool.response.ts";
import { UpdateToolRequest } from "../schemas/update-tool.request.ts";

export const TOOL_ID_PARAM: ApiParamOptions = {
  name: "toolId",
  schema: { type: "string", pattern: "^tool_[0-9a-f-]{36}$" },
};

const READ = Access.workspace(WorkspaceActions.READ);
const MANAGE_AGENTS = Access.workspace(WorkspaceActions.MANAGE_AGENTS);

export const ToolsEndpoints = {
  list: {
    access: READ,
    status: HttpStatus.OK,
    message: UpstreamsMessages.TOOLS_RETRIEVED,
    query: ListToolsRequest,
    response: ToolResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  get: {
    access: READ,
    status: HttpStatus.OK,
    message: UpstreamsMessages.TOOL_RETRIEVED,
    params: [TOOL_ID_PARAM],
    response: ToolDetailResponseDoc,
  },
  update: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: UpstreamsMessages.TOOL_UPDATED,
    params: [TOOL_ID_PARAM],
    body: UpdateToolRequest,
    response: ToolResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.VERSION_CONFLICT,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
