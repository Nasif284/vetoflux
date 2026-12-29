import type { ToolFingerprint } from "../../domain/entities/tool-fingerprint.entity.ts";
import type { Tool } from "../../domain/entities/tool.entity.ts";
import type { IToolFingerprintSummary } from "../ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";

export function toToolFingerprintSummary(
  fingerprint: ToolFingerprint,
  tool: Tool,
): IToolFingerprintSummary {
  return {
    id: fingerprint.id.value,
    toolId: fingerprint.toolId.value,
    descriptionHash: fingerprint.hashes.description,
    schemaHash: fingerprint.hashes.schema,
    definition: fingerprint.definition.toJSON(),
    status: fingerprint.status,
    reviewedBy: fingerprint.reviewedBy?.value ?? null,
    reviewedAt: fingerprint.reviewedAt,
    createdAt: fingerprint.createdAt,
    isCurrent: fingerprint.id.equals(tool.currentFingerprintId),
    isApproved:
      tool.approvedFingerprintId !== null && fingerprint.id.equals(tool.approvedFingerprintId),
  };
}
