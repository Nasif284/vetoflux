import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { ICreateWorkspaceResult } from "../../../application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import type { IListMyWorkspacesResult } from "../../../application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { IWorkspaceResponse } from "../schemas/workspace.response.ts";

export function toPublicWorkspaceId(uuid: string): string {
  return `ws_${uuid}`;
}

export function toWorkspaceResponse(workspace: Workspace, role: Role): IWorkspaceResponse {
  return {
    id: toPublicWorkspaceId(workspace.id.value),
    slug: workspace.slug.value,
    name: workspace.name.value,
    status: workspace.status,
    timeZone: workspace.timeZone.value,
    failModeWriteTools: workspace.failModeWriteTools,
    failModeReadTools: workspace.failModeReadTools,
    auditRetentionClass: workspace.auditRetentionClass,
    dailyBudgetMicros: workspace.dailyBudgetMicros?.toString() ?? null,
    restoreLlmReplies: workspace.restoreLlmReplies,
    configVersion: workspace.configVersion,
    createdAt: workspace.createdAt.toISOString(),
    version: workspace.version,
    myRole: role.value,
  };
}

export function toCreatedWorkspaceResponse(result: ICreateWorkspaceResult): IWorkspaceResponse {
  return {
    id: toPublicWorkspaceId(result.id),
    slug: result.slug,
    name: result.name,
    status: result.status,
    timeZone: result.timeZone,
    failModeWriteTools: result.failModeWriteTools,
    failModeReadTools: result.failModeReadTools,
    auditRetentionClass: result.auditRetentionClass,
    dailyBudgetMicros: result.dailyBudgetMicros,
    restoreLlmReplies: result.restoreLlmReplies,
    configVersion: result.configVersion,
    createdAt: result.createdAt,
    version: result.version,
    myRole: result.myRole,
  };
}

export function toWorkspacePage(result: IListMyWorkspacesResult): IPage<IWorkspaceResponse> {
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
