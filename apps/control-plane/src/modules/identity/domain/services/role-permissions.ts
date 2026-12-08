import type { Role, RoleName } from "../value-objects/role.value-object.ts";
import type {
  WorkspaceAction,
  WorkspaceActionName,
} from "../value-objects/workspace-action.value-object.ts";

// The api.md "Roles" table (spec §2.2). Typed as a full Record, so adding an action without a
// row here does not compile.
const ALLOWED_ROLES: Readonly<Record<WorkspaceActionName, readonly RoleName[]>> = Object.freeze({
  read: ["owner", "admin", "approver", "viewer"],
  decide_approvals: ["owner", "admin", "approver"],
  manage_agents: ["owner", "admin"],
  manage_policies: ["owner", "admin"],
  manage_workspace: ["owner", "admin"],
  manage_members: ["owner", "admin"],
  start_audit_jobs: ["owner", "admin", "viewer"],
  archive_workspace: ["owner"],
});

export class RolePermissions {
  // Security: deny by default; a role is allowed only if the table lists it for the action.
  allows(role: Role, action: WorkspaceAction): boolean {
    return ALLOWED_ROLES[action.value].includes(role.value);
  }
}
