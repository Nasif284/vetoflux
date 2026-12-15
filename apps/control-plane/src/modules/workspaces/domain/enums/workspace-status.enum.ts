// The same list as the ck_workspaces__status CHECK.
export const WorkspaceStatuses = Object.freeze({
  ACTIVE: "active",
  SUSPENDED: "suspended",
  ARCHIVED: "archived",
} as const);

export type WorkspaceStatus = (typeof WorkspaceStatuses)[keyof typeof WorkspaceStatuses];

export const WORKSPACE_STATUS_VALUES: readonly WorkspaceStatus[] = Object.freeze(
  Object.values(WorkspaceStatuses),
);
