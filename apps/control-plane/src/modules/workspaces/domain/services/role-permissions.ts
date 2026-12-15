import type { Role } from "../value-objects/role.value-object.ts";
import type { WorkspaceAction } from "../value-objects/workspace-action.value-object.ts";
import { Roles, type RoleName } from "../enums/role.enum.ts";
import { WorkspaceActions, type WorkspaceActionName } from "../enums/workspace-action.enum.ts";

// The api.md "Roles" table (spec §2.2); a full Record, so a missing action does not compile.
const ALLOWED_ROLES: Readonly<Record<WorkspaceActionName, readonly RoleName[]>> = Object.freeze({
  [WorkspaceActions.READ]: [Roles.OWNER, Roles.ADMIN, Roles.APPROVER, Roles.VIEWER],
  [WorkspaceActions.DECIDE_APPROVALS]: [Roles.OWNER, Roles.ADMIN, Roles.APPROVER],
  [WorkspaceActions.MANAGE_AGENTS]: [Roles.OWNER, Roles.ADMIN],
  [WorkspaceActions.MANAGE_POLICIES]: [Roles.OWNER, Roles.ADMIN],
  [WorkspaceActions.MANAGE_WORKSPACE]: [Roles.OWNER, Roles.ADMIN],
  [WorkspaceActions.MANAGE_MEMBERS]: [Roles.OWNER, Roles.ADMIN],
  [WorkspaceActions.START_AUDIT_JOBS]: [Roles.OWNER, Roles.ADMIN, Roles.VIEWER],
  [WorkspaceActions.ARCHIVE_WORKSPACE]: [Roles.OWNER],
});

export class RolePermissions {
  // Security: deny by default; a role is allowed only if the table lists it for the action.
  allows(role: Role, action: WorkspaceAction): boolean {
    return ALLOWED_ROLES[action.value].includes(role.value);
  }
}
