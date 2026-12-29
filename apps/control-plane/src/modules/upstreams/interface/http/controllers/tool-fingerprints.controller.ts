import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  APPROVE_TOOL_FINGERPRINT,
  type IApproveToolFingerprint,
} from "../../../application/ports/use-cases/tools/approve-tool-fingerprint.use-case.port.ts";
import {
  LIST_TOOL_FINGERPRINTS,
  type IListToolFingerprints,
} from "../../../application/ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import {
  REJECT_TOOL_FINGERPRINT,
  type IRejectToolFingerprint,
} from "../../../application/ports/use-cases/tools/reject-tool-fingerprint.use-case.port.ts";
import { ToolFingerprintsEndpoints } from "../endpoints/tool-fingerprints.endpoints.ts";
import { parseToolFingerprintId } from "../ids/tool-fingerprint-id.ts";
import { parseToolId } from "../ids/tool-id.ts";
import { toToolFingerprintPage } from "../presenters/tool-fingerprint.presenter.ts";
import { toToolResponse } from "../presenters/tool.presenter.ts";
import { ListToolFingerprintsRequest } from "../schemas/list-tool-fingerprints.request.ts";
import type { IToolFingerprintResponse } from "../schemas/tool-fingerprint.response.ts";
import type { IToolResponse } from "../schemas/tool.response.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("tools")
@Controller("workspaces/:ws/tools/:toolId/fingerprints")
export class ToolFingerprintsController {
  readonly #listToolFingerprints: IListToolFingerprints;
  readonly #approveToolFingerprint: IApproveToolFingerprint;
  readonly #rejectToolFingerprint: IRejectToolFingerprint;

  constructor(
    @Inject(LIST_TOOL_FINGERPRINTS) listToolFingerprints: IListToolFingerprints,
    @Inject(APPROVE_TOOL_FINGERPRINT) approveToolFingerprint: IApproveToolFingerprint,
    @Inject(REJECT_TOOL_FINGERPRINT) rejectToolFingerprint: IRejectToolFingerprint,
  ) {
    this.#listToolFingerprints = listToolFingerprints;
    this.#approveToolFingerprint = approveToolFingerprint;
    this.#rejectToolFingerprint = rejectToolFingerprint;
  }

  @Get()
  @Endpoint(ToolFingerprintsEndpoints.list)
  async list(
    @Param("toolId") rawToolId: string,
    @ValidQuery(ListToolFingerprintsRequest) query: ListToolFingerprintsRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IToolFingerprintResponse>> {
    const result = await this.#listToolFingerprints.execute({
      ...context,
      toolId: parseToolId(rawToolId),
      ...paginationOf(query),
    });
    return toToolFingerprintPage(result);
  }

  @Post(":fingerprintId/approve")
  @Endpoint(ToolFingerprintsEndpoints.approve)
  async approve(
    @Param("toolId") rawToolId: string,
    @Param("fingerprintId") rawFingerprintId: string,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IToolResponse> {
    const result = await this.#approveToolFingerprint.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      toolId: parseToolId(rawToolId),
      fingerprintId: parseToolFingerprintId(rawFingerprintId),
    });
    return toToolResponse(result);
  }

  @Post(":fingerprintId/reject")
  @Endpoint(ToolFingerprintsEndpoints.reject)
  async reject(
    @Param("toolId") rawToolId: string,
    @Param("fingerprintId") rawFingerprintId: string,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IToolResponse> {
    const result = await this.#rejectToolFingerprint.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      toolId: parseToolId(rawToolId),
      fingerprintId: parseToolFingerprintId(rawFingerprintId),
    });
    return toToolResponse(result);
  }
}
