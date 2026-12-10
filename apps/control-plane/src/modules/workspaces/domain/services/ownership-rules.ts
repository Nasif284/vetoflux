import { DomainError } from "@vetoflux/errors";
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

function forbidden(): DomainError {
  return new DomainError("VF_FORBIDDEN", "Your role does not allow this change.");
}

function lastOwner(): DomainError {
  return new DomainError("VF_LAST_OWNER", "A workspace must keep at least one owner.");
}

function canManageMembers(role: Role): boolean {
  return role.value === "owner" || role.value === "admin";
}

// Security: "<= 1", not "=== 1". A count of 0 means the data is already wrong, and the change
// is refused rather than allowed.
function isLastOwner(ownerCount: number): boolean {
  return ownerCount <= 1;
}

// The owner-role rules (spec Q4, api.md "Roles"): only an owner may give or take the owner role or
// remove an owner; an admin may change and remove admins, approvers and viewers; any member may
// leave unless they are the last owner. The caller counts owners under a row lock on the
// workspace, so two changes running at once cannot both pass the last-owner check.
export class OwnershipRules {
  checkRoleChange(check: RoleChangeCheck): void {
    // The route guard already requires manage_members; checked again so this rule holds alone.
    if (!canManageMembers(check.actorRole)) {
      throw forbidden();
    }
    const touchesOwnerRole =
      check.targetCurrentRole.value === "owner" || check.newRole.value === "owner";
    if (touchesOwnerRole && check.actorRole.value !== "owner") {
      throw forbidden();
    }
    const demotesAnOwner =
      check.targetCurrentRole.value === "owner" && check.newRole.value !== "owner";
    if (demotesAnOwner && isLastOwner(check.ownerCount)) {
      throw lastOwner();
    }
  }

  checkRemoval(check: RemovalCheck): void {
    if (!check.actorIsTarget) {
      if (!canManageMembers(check.actorRole)) {
        throw forbidden();
      }
      if (check.targetRole.value === "owner" && check.actorRole.value !== "owner") {
        throw forbidden();
      }
    }
    // Applies to leaving as well: the last owner cannot walk away from the workspace.
    if (check.targetRole.value === "owner" && isLastOwner(check.ownerCount)) {
      throw lastOwner();
    }
  }
}
