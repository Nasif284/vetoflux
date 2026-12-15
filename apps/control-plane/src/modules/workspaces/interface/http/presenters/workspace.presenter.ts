import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { CreateWorkspaceResult } from "../../../application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import type { ListMyWorkspacesResult } from "../../../application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { WorkspaceResponse } from "../schemas/workspace.response.ts";

/** `ws_` + the dashed lowercase UUID (docs/specs/s4-foundation.md §4.8). */
export function toPublicWorkspaceId(uuid: string): string {
  return `ws_${uuid}`;
}

// Security: fields listed one by one, so a new Workspace field never leaks into a response.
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

export function toWorkspacePage(result: ListMyWorkspacesResult): Page<WorkspaceResponse> {
  return {
    data: result.items.map(({ workspace, role }) => toWorkspaceResponse(workspace, role)),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}
