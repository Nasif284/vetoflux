import type { ToolFingerprint as ToolFingerprintRow } from "../../../../../generated/prisma/client.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import { TOOL_FINGERPRINT_STATUS_VALUES } from "../../../domain/enums/tool-fingerprint-status.enum.ts";
import { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import { oneOf } from "./stored-value.ts";

export const FINGERPRINT_HASHES_SELECT = { descriptionHash: true, schemaHash: true } as const;

export type FingerprintHashesRow = Pick<ToolFingerprintRow, "descriptionHash" | "schemaHash">;

export const ToolFingerprintMapper = {
  toHashes(row: FingerprintHashesRow): FingerprintHashes {
    return FingerprintHashes.create({ description: row.descriptionHash, schema: row.schemaHash });
  },

  toDomain(row: ToolFingerprintRow): ToolFingerprint {
    try {
      return ToolFingerprint.restore({
        id: ToolFingerprintId.create(row.id),
        toolId: ToolId.create(row.toolId),
        hashes: ToolFingerprintMapper.toHashes(row),
        definition: ToolDefinition.create(row.definition),
        status: oneOf(TOOL_FINGERPRINT_STATUS_VALUES, row.status, "status"),
        reviewedBy: row.reviewedBy === null ? null : UserId.create(row.reviewedBy),
        reviewedAt: row.reviewedAt,
        createdAt: row.createdAt,
      });
    } catch (error) {
      throw new Error("A stored tool fingerprint row is not valid.", { cause: error });
    }
  },
};
