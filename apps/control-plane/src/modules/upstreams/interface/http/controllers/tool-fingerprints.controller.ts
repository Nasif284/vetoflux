import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  APPROVE_TOOL_FINGERPRINT,
  type ApproveToolFingerprint,
} from "../../../application/ports/use-cases/tools/approve-tool-fingerprint.use-case.port.ts";
import {
  LIST_TOOL_FINGERPRINTS,
  type ListToolFingerprints,
} from "../../../application/ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import {
  REJECT_TOOL_FINGERPRINT,
  type RejectToolFingerprint,
} from "../../../application/ports/use-cases/tools/reject-tool-fingerprint.use-case.port.ts";
import { ToolFingerprintsEndpoints } from "../endpoints/tool-fingerprints.endpoints.ts";
import { parseToolFingerprintId } from "../ids/tool-fingerprint-id.ts";
import { parseToolId } from "../ids/tool-id.ts";
import { toToolFingerprintPage } from "../presenters/tool-fingerprint.presenter.ts";
import { toToolResponse } from "../presenters/tool.presenter.ts";
import { ListToolFingerprintsRequest } from "../schemas/list-tool-fingerprints.request.ts";
import type { ToolFingerprintResponse } from "../schemas/tool-fingerprint.response.ts";
import type { ToolResponse } from "../schemas/tool.response.ts";

interface ClientRequest {
  ip: string;
}

@ApiTags("tools")
@Controller("workspaces/:ws/tools/:toolId/fingerprints")
export class ToolFingerprintsController {
  readonly #listToolFingerprints: ListToolFingerprints;
  readonly #approveToolFingerprint: ApproveToolFingerprint;
  readonly #rejectToolFingerprint: RejectToolFingerprint;

  constructor(
    @Inject(LIST_TOOL_FINGERPRINTS) listToolFingerprints: ListToolFingerprints,
    @Inject(APPROVE_TOOL_FINGERPRINT) approveToolFingerprint: ApproveToolFingerprint,
    @Inject(REJECT_TOOL_FINGERPRINT) rejectToolFingerprint: RejectToolFingerprint,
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
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<Page<ToolFingerprintResponse>> {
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
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<ToolResponse> {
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
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<ToolResponse> {
    const result = await this.#rejectToolFingerprint.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      toolId: parseToolId(rawToolId),
      fingerprintId: parseToolFingerprintId(rawFingerprintId),
    });
    return toToolResponse(result);
  }
}
