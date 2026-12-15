import { WorkspacesErrors } from "../errors/workspaces.errors.ts";
import type { Role } from "../value-objects/role.value-object.ts";

export interface RoleChangeCheck {
  actorRole: Role;
  targetCurrentRole: Role;
  newRole: Role;
  ownerCount: number;
}

export interface RemovalCheck {
  actorRole: Role;
  targetRole: Role;
  ownerCount: number;
  actorIsTarget: boolean;
}

function canManageMembers(role: Role): boolean {
  return role.value === "owner" || role.value === "admin";
}

// Security: "<= 1", not "=== 1": a count of 0 means bad data, so the change is refused.
function isLastOwner(ownerCount: number): boolean {
  return ownerCount <= 1;
}

// Owner-role rules (spec Q4, api.md "Roles"); the caller counts owners under a workspace lock.
export class OwnershipRules {
  checkRoleChange(check: RoleChangeCheck): void {
    // The route guard already requires manage_members; checked again so this rule holds alone.
    if (!canManageMembers(check.actorRole)) {
      throw WorkspacesErrors.roleChangeNotAllowed();
    }
    const touchesOwnerRole =
      check.targetCurrentRole.value === "owner" || check.newRole.value === "owner";
    if (touchesOwnerRole && check.actorRole.value !== "owner") {
      throw WorkspacesErrors.roleChangeNotAllowed();
    }
    const demotesAnOwner =
      check.targetCurrentRole.value === "owner" && check.newRole.value !== "owner";
    if (demotesAnOwner && isLastOwner(check.ownerCount)) {
      throw WorkspacesErrors.lastOwner();
    }
  }

  checkRemoval(check: RemovalCheck): void {
    if (!check.actorIsTarget) {
      if (!canManageMembers(check.actorRole)) {
        throw WorkspacesErrors.roleChangeNotAllowed();
      }
      if (check.targetRole.value === "owner" && check.actorRole.value !== "owner") {
        throw WorkspacesErrors.roleChangeNotAllowed();
      }
    }
    // Applies to leaving as well: the last owner cannot walk away from the workspace.
    if (check.targetRole.value === "owner" && isLastOwner(check.ownerCount)) {
      throw WorkspacesErrors.lastOwner();
    }
  }
}
