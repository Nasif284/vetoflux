import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type {
  IListToolFingerprintsResult,
  IToolFingerprintSummary,
} from "../../../application/ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import { toPublicToolFingerprintId } from "../ids/tool-fingerprint-id.ts";
import { toPublicToolId } from "../ids/tool-id.ts";
import { toPublicUserId } from "../ids/user-id.ts";
import type { IToolFingerprintResponse } from "../schemas/tool-fingerprint.response.ts";

export function toToolFingerprintResponse(
  summary: IToolFingerprintSummary,
): IToolFingerprintResponse {
  return {
    id: toPublicToolFingerprintId(summary.id),
    toolId: toPublicToolId(summary.toolId),
    descriptionHash: Buffer.from(summary.descriptionHash).toString("hex"),
    schemaHash: Buffer.from(summary.schemaHash).toString("hex"),
    definition: summary.definition,
    scanFindings: null,
    status: summary.status,
    reviewedBy: summary.reviewedBy === null ? null : toPublicUserId(summary.reviewedBy),
    reviewedAt: summary.reviewedAt?.toISOString() ?? null,
    createdAt: summary.createdAt.toISOString(),
    isCurrent: summary.isCurrent,
    isApproved: summary.isApproved,
  };
}

export function toToolFingerprintPage(
  result: IListToolFingerprintsResult,
): IPage<IToolFingerprintResponse> {
  return {
    data: result.items.map(toToolFingerprintResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}
