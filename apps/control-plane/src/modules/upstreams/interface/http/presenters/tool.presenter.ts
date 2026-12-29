import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type {
  IGetToolResult,
  IToolSummary,
} from "../../../application/ports/use-cases/tools/get-tool.use-case.port.ts";
import type { IListToolsResult } from "../../../application/ports/use-cases/tools/list-tools.use-case.port.ts";
import { toPublicToolFingerprintId } from "../ids/tool-fingerprint-id.ts";
import { toPublicToolId } from "../ids/tool-id.ts";
import { toPublicUpstreamId } from "../ids/upstream-id.ts";
import type { IToolDetailResponse } from "../schemas/tool-detail.response.ts";
import type { IToolResponse } from "../schemas/tool.response.ts";

export function toToolResponse(summary: IToolSummary): IToolResponse {
  const { labels, approvedFingerprintId } = summary;
  return {
    id: toPublicToolId(summary.id),
    upstreamId: toPublicUpstreamId(summary.upstreamId),
    name: summary.name,
    title: summary.title,
    status: summary.status,
    heldReason: summary.heldReason,
    labels: {
      readsPrivate: labels.readsPrivate,
      readsUntrusted: labels.readsUntrusted,
      sendsExternal: labels.sendsExternal,
      writesData: labels.writesData,
      canReceivePii: labels.canReceivePii,
    },
    labelSource: summary.labelSource,
    currentFingerprintId: toPublicToolFingerprintId(summary.currentFingerprintId),
    approvedFingerprintId:
      approvedFingerprintId === null ? null : toPublicToolFingerprintId(approvedFingerprintId),
    firstSeenAt: summary.firstSeenAt.toISOString(),
    lastSeenAt: summary.lastSeenAt.toISOString(),
    createdAt: summary.createdAt.toISOString(),
    updatedAt: summary.updatedAt.toISOString(),
    version: summary.version,
  };
}

export function toToolPage(result: IListToolsResult): IPage<IToolResponse> {
  return {
    data: result.items.map(toToolResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}

export function toToolDetailResponse(result: IGetToolResult): IToolDetailResponse {
  return { ...toToolResponse(result), currentDefinition: result.currentDefinition };
}
