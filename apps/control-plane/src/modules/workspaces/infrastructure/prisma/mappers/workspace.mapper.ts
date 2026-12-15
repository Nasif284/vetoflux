import type { Workspace as WorkspaceRow } from "../../../../../generated/prisma/client.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { WORKSPACE_STATUS_VALUES } from "../../../domain/enums/workspace-status.enum.ts";
import { FAIL_MODE_VALUES } from "../../../domain/enums/fail-mode.enum.ts";
import { AUDIT_RETENTION_CLASS_VALUES } from "../../../domain/enums/audit-retention-class.enum.ts";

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
      // created_by NULL means the creator was deleted; the entity has no such state: a broken row.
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
        status: oneOf(WORKSPACE_STATUS_VALUES, row.status, "status"),
        failModeWriteTools: oneOf(
          FAIL_MODE_VALUES,
          row.failModeWriteTools,
          "fail_mode_write_tools",
        ),
        failModeReadTools: oneOf(FAIL_MODE_VALUES, row.failModeReadTools, "fail_mode_read_tools"),
        auditRetentionClass: oneOf(
          AUDIT_RETENTION_CLASS_VALUES,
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
      // A stored row that breaks a domain rule is a server fault: a plain Error, so a 500.
      throw new Error("A stored workspace row is not valid.", { cause: error });
    }
  },
};
