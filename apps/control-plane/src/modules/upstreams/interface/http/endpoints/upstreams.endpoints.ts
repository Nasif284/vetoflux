import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import { UpstreamsMessages } from "../messages/upstreams.messages.ts";
import { AddUpstreamRequest } from "../schemas/add-upstream.request.ts";
import { ListUpstreamsRequest } from "../schemas/list-upstreams.request.ts";
import { UpdateUpstreamRequest } from "../schemas/update-upstream.request.ts";
import { UpstreamDetailResponseDoc } from "../schemas/upstream-detail.response.ts";
import { UpstreamResponseDoc } from "../schemas/upstream.response.ts";

export const UPSTREAM_ID_PARAM: ApiParamOptions = {
  name: "upstreamId",
  schema: { type: "string", pattern: "^up_[0-9a-f-]{36}$" },
};

const READ = Access.workspace(WorkspaceActions.READ);
const MANAGE_AGENTS = Access.workspace(WorkspaceActions.MANAGE_AGENTS);

export const UpstreamsEndpoints = {
  add: {
    access: MANAGE_AGENTS,
    status: HttpStatus.CREATED,
    message: UpstreamsMessages.UPSTREAM_ADDED,
    body: AddUpstreamRequest,
    response: UpstreamResponseDoc,
    errors: [ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ErrorCodes.CONFLICT],
  },
  list: {
    access: READ,
    status: HttpStatus.OK,
    message: UpstreamsMessages.UPSTREAMS_RETRIEVED,
    query: ListUpstreamsRequest,
    response: UpstreamResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  get: {
    access: READ,
    status: HttpStatus.OK,
    message: UpstreamsMessages.UPSTREAM_RETRIEVED,
    params: [UPSTREAM_ID_PARAM],
    response: UpstreamDetailResponseDoc,
  },
  update: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: UpstreamsMessages.UPSTREAM_UPDATED,
    params: [UPSTREAM_ID_PARAM],
    body: UpdateUpstreamRequest,
    response: UpstreamResponseDoc,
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
    message: UpstreamsMessages.UPSTREAM_ARCHIVED,
    params: [UPSTREAM_ID_PARAM],
    response: UpstreamResponseDoc,
    errors: [ErrorCodes.CONFLICT, ErrorCodes.IN_USE],
  },
} as const satisfies Record<string, EndpointOptions>;
