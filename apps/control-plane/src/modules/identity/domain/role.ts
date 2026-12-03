/** A member's role in one workspace (`memberships.role` CHECK in the db doc). */
export const ROLES = Object.freeze(["owner", "admin", "approver", "viewer"] as const);
export type Role = (typeof ROLES)[number];

/** One action per row of the api.md "Roles" table, in the same order. */
export const WORKSPACE_ACTIONS = Object.freeze([
  "read",
  "decide_approvals",
  "manage_agents",
  "manage_policies",
  "manage_settings",
  "manage_members",
  "start_integrity_checks",
  "archive_workspace",
] as const);
export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

// Copied row by row from api.md "Roles" (spec s4-sign-in §3.2). Each row lists the roles that
// may do the action; any role not listed is denied. Frozen so no code can widen it at runtime.
const ALLOWED_ROLES: Readonly<Record<WorkspaceAction, readonly Role[]>> = Object.freeze({
  read: Object.freeze(["owner", "admin", "approver", "viewer"] as const),
  // S3 also checks that the approver is in the approval's group; that is not checked here.
  decide_approvals: Object.freeze(["owner", "admin", "approver"] as const),
  manage_agents: Object.freeze(["owner", "admin"] as const),
  manage_policies: Object.freeze(["owner", "admin"] as const),
  manage_settings: Object.freeze(["owner", "admin"] as const),
  manage_members: Object.freeze(["owner", "admin"] as const),
  // Viewers may start these, approvers may not: easy to get wrong, so it is tested by name.
  start_integrity_checks: Object.freeze(["owner", "admin", "viewer"] as const),
  archive_workspace: Object.freeze(["owner"] as const),
});

export function isRole(value: string): value is Role {
  // `includes` compares with ===, so names such as "__proto__" or "constructor" never match,
  // as they could with an `in` check on an object.
  return (ROLES as readonly string[]).includes(value);
}

export function isWorkspaceAction(value: string): value is WorkspaceAction {
  return (WORKSPACE_ACTIONS as readonly string[]).includes(value);
}

/**
 * Whether `role` may do `action`. Both are plain strings because the role comes from the
 * database: an unknown role or action is never allowed (fail closed).
 */
export function isAllowed(role: string, action: string): boolean {
  if (!isRole(role) || !isWorkspaceAction(action)) {
    return false;
  }
  return ALLOWED_ROLES[action].includes(role);
}
