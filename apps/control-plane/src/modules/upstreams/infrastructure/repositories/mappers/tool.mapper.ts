import type { Tool as ToolRow } from "../../../../../generated/prisma/client.ts";
import { ToolName } from "../../../../../shared/domain/value-objects/tool-name.value-object.ts";
import { Tool } from "../../../domain/entities/tool.entity.ts";
import { LABEL_SOURCE_VALUES } from "../../../domain/enums/label-source.enum.ts";
import { TOOL_STATUS_VALUES } from "../../../domain/enums/tool-status.enum.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../domain/value-objects/tool-labels.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { oneOf } from "./stored-value.ts";

export const ToolMapper = {
  toDomain(row: ToolRow): Tool {
    try {
      return Tool.restore({
        id: ToolId.create(row.id),
        upstreamId: UpstreamId.create(row.upstreamId),
        name: ToolName.create(row.name),
        title: row.title,
        currentFingerprintId: ToolFingerprintId.create(row.currentFingerprintId),
        approvedFingerprintId:
          row.approvedFingerprintId === null
            ? null
            : ToolFingerprintId.create(row.approvedFingerprintId),
        status: oneOf(TOOL_STATUS_VALUES, row.status, "status"),
        labels: ToolLabels.create({
          readsPrivate: row.readsPrivate,
          readsUntrusted: row.readsUntrusted,
          sendsExternal: row.sendsExternal,
          writesData: row.writesData,
          canReceivePii: row.canReceivePii,
        }),
        labelSource: oneOf(LABEL_SOURCE_VALUES, row.labelSource, "label_source"),
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        archivedAt: row.archivedAt,
        version: row.version,
      });
    } catch (error) {
      throw new Error("A stored tool row is not valid.", { cause: error });
    }
  },
};
