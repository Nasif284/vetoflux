import type { Workspace } from "../../domain/entities/workspace.entity.ts";
import { Roles } from "../../domain/enums/role.enum.ts";
import type { ICreateWorkspaceResult } from "../ports/use-cases/workspaces/create-workspace.use-case.port.ts";

export function toCreateWorkspaceResult(workspace: Workspace): ICreateWorkspaceResult {
  return {
    id: workspace.id.value,
    slug: workspace.slug.value,
    name: workspace.name.value,
    timeZone: workspace.timeZone.value,
    status: workspace.status,
    failModeWriteTools: workspace.failModeWriteTools,
    failModeReadTools: workspace.failModeReadTools,
    auditRetentionClass: workspace.auditRetentionClass,
    dailyBudgetMicros: workspace.dailyBudgetMicros?.toString() ?? null,
    restoreLlmReplies: workspace.restoreLlmReplies,
    configVersion: workspace.configVersion,
    createdAt: workspace.createdAt.toISOString(),
    version: workspace.version,
    myRole: Roles.OWNER,
  };
}
