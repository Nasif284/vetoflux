import { WorkspacesErrors } from "../errors/workspaces.errors.ts";
import type { Role } from "../value-objects/role.value-object.ts";
import { Roles } from "../enums/role.enum.ts";

export interface IRoleChangeCheck {
  actorRole: Role;
  targetCurrentRole: Role;
  newRole: Role;
  ownerCount: number;
}

export interface IRemovalCheck {
  actorRole: Role;
  targetRole: Role;
  ownerCount: number;
  actorIsTarget: boolean;
}

function canManageMembers(role: Role): boolean {
  return role.value === Roles.OWNER || role.value === Roles.ADMIN;
}

// Security: "<= 1", not "=== 1": a count of 0 means bad data, so the change is refused.
function isLastOwner(ownerCount: number): boolean {
  return ownerCount <= 1;
}

export class OwnershipRules {
  checkRoleChange(check: IRoleChangeCheck): void {
    if (!canManageMembers(check.actorRole)) {
      throw WorkspacesErrors.roleChangeNotAllowed();
    }
    const touchesOwnerRole =
      check.targetCurrentRole.value === Roles.OWNER || check.newRole.value === Roles.OWNER;
    if (touchesOwnerRole && check.actorRole.value !== Roles.OWNER) {
      throw WorkspacesErrors.roleChangeNotAllowed();
    }
    const demotesAnOwner =
      check.targetCurrentRole.value === Roles.OWNER && check.newRole.value !== Roles.OWNER;
    if (demotesAnOwner && isLastOwner(check.ownerCount)) {
      throw WorkspacesErrors.lastOwner();
    }
  }

  checkRemoval(check: IRemovalCheck): void {
    if (!check.actorIsTarget) {
      if (!canManageMembers(check.actorRole)) {
        throw WorkspacesErrors.roleChangeNotAllowed();
      }
      if (check.targetRole.value === Roles.OWNER && check.actorRole.value !== Roles.OWNER) {
        throw WorkspacesErrors.roleChangeNotAllowed();
      }
    }
    if (check.targetRole.value === Roles.OWNER && isLastOwner(check.ownerCount)) {
      throw WorkspacesErrors.lastOwner();
    }
  }
}
