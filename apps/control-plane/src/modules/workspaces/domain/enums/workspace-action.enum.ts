// The actions of the api.md "Roles" table; RolePermissions says which role may do each.
export const WorkspaceActions = Object.freeze({
  READ: "read",
  DECIDE_APPROVALS: "decide_approvals",
  MANAGE_AGENTS: "manage_agents",
  MANAGE_POLICIES: "manage_policies",
  MANAGE_WORKSPACE: "manage_workspace",
  MANAGE_MEMBERS: "manage_members",
  START_AUDIT_JOBS: "start_audit_jobs",
  ARCHIVE_WORKSPACE: "archive_workspace",
} as const);

export type WorkspaceActionName = (typeof WorkspaceActions)[keyof typeof WorkspaceActions];

export const WORKSPACE_ACTION_VALUES: readonly WorkspaceActionName[] = Object.freeze(
  Object.values(WorkspaceActions),
);
