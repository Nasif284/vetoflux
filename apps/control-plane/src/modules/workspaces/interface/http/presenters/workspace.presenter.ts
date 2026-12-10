import type { CreateWorkspaceResult } from "../../../application/use-cases/workspaces/create-workspace.use-case.ts";
import type { ListMyWorkspacesResult } from "../../../application/use-cases/workspaces/list-my-workspaces.use-case.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import { encodeCursor } from "../pagination/cursor.ts";
import type { WorkspacePageResponse } from "../schemas/workspace-page.response.ts";
import type { WorkspaceResponse } from "../schemas/workspace.response.ts";

/** `ws_` + the dashed lowercase UUID (docs/specs/s4-foundation.md §4.8). */
export function toPublicWorkspaceId(uuid: string): string {
  return `ws_${uuid}`;
}

// Security: fields are listed one by one, so a new field on Workspace (created_by, archived_at…)
// never reaches a response by accident.
export function toWorkspaceResponse(workspace: Workspace, role: Role): WorkspaceResponse {
  return {
    id: toPublicWorkspaceId(workspace.id.value),
    slug: workspace.slug.value,
    name: workspace.name.value,
    status: workspace.status,
    time_zone: workspace.timeZone.value,
    fail_mode_write_tools: workspace.failModeWriteTools,
    fail_mode_read_tools: workspace.failModeReadTools,
    audit_retention_class: workspace.auditRetentionClass,
    daily_budget_micros: workspace.dailyBudgetMicros?.toString() ?? null,
    restore_llm_replies: workspace.restoreLlmReplies,
    config_version: workspace.configVersion,
    created_at: workspace.createdAt.toISOString(),
    version: workspace.version,
    my_role: role.value,
  };
}

// The first answer and an Idempotency-Key replay both come through here, so they match.
export function toCreatedWorkspaceResponse(result: CreateWorkspaceResult): WorkspaceResponse {
  return {
    id: toPublicWorkspaceId(result.id),
    slug: result.slug,
    name: result.name,
    status: result.status,
    time_zone: result.timeZone,
    fail_mode_write_tools: result.failModeWriteTools,
    fail_mode_read_tools: result.failModeReadTools,
    audit_retention_class: result.auditRetentionClass,
    daily_budget_micros: result.dailyBudgetMicros,
    restore_llm_replies: result.restoreLlmReplies,
    config_version: result.configVersion,
    created_at: result.createdAt,
    version: result.version,
    my_role: result.myRole,
  };
}

export function toWorkspacePageResponse(result: ListMyWorkspacesResult): WorkspacePageResponse {
  return {
    items: result.items.map(({ workspace, role }) => toWorkspaceResponse(workspace, role)),
    next_cursor: result.nextCursor === null ? null : encodeCursor(result.nextCursor),
  };
}
