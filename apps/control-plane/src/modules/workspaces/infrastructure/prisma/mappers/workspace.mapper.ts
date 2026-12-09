import type { Workspace as WorkspaceRow } from "../../../../../generated/prisma/client.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  AUDIT_RETENTION_CLASSES,
  FAIL_MODES,
  Workspace,
  WORKSPACE_STATUSES,
} from "../../../domain/entities/workspace.entity.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";

function oneOf<T extends string>(allowed: readonly T[], raw: string, column: string): T {
  const found = allowed.find((value) => value === raw);
  if (found === undefined) {
    throw new Error(`Unknown ${column} value.`);
  }
  return found;
}

export const WorkspaceMapper = {
  toDomain(row: WorkspaceRow): Workspace {
    try {
      // created_by is set to NULL only if the creator's user row is deleted; the entity has no
      // such state, so the row is treated as broken rather than given a made-up creator.
      if (row.createdBy === null) {
        throw new Error("Workspace has no creator.");
      }
      // config_version is a bigint column; the entity keeps a number, exact up to 2^53 - 1.
      const configVersion = Number(row.configVersion);
      if (!Number.isSafeInteger(configVersion)) {
        throw new Error("config_version is too large.");
      }
      return Workspace.restore({
        id: WorkspaceId.create(row.id),
        slug: WorkspaceSlug.create(row.slug),
        name: WorkspaceName.create(row.name),
        timeZone: TimeZone.create(row.timeZone),
        status: oneOf(WORKSPACE_STATUSES, row.status, "status"),
        failModeWriteTools: oneOf(FAIL_MODES, row.failModeWriteTools, "fail_mode_write_tools"),
        failModeReadTools: oneOf(FAIL_MODES, row.failModeReadTools, "fail_mode_read_tools"),
        auditRetentionClass: oneOf(
          AUDIT_RETENTION_CLASSES,
          row.auditRetentionClass,
          "audit_retention_class",
        ),
        dailyBudgetMicros: row.dailyBudgetMicros,
        restoreLlmReplies: row.restoreLlmReplies,
        configVersion,
        createdBy: UserId.create(row.createdBy),
        createdAt: row.createdAt,
        archivedAt: row.archivedAt,
        version: row.version,
      });
    } catch (error) {
      // A stored row that breaks a domain rule is a server fault, not bad client input: a plain
      // Error becomes a generic 500 instead of the value objects' 400 VF_VALIDATION_FAILED.
      throw new Error("A stored workspace row is not valid.", { cause: error });
    }
  },
};
