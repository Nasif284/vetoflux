import type { WorkspaceRole } from "../interfaces/workspaces.interfaces.ts";
import { INVITE_ROLE_VALUES, ROLE_VALUES, Roles } from "./roles.ts";

export function canManageMembers(myRole: WorkspaceRole): boolean {
  return myRole === Roles.OWNER || myRole === Roles.ADMIN;
}

export function canManageAgents(myRole: WorkspaceRole): boolean {
  return myRole === Roles.OWNER || myRole === Roles.ADMIN;
}

export function canManageUpstreams(myRole: WorkspaceRole): boolean {
  return myRole === Roles.OWNER || myRole === Roles.ADMIN;
}

export function canManageTools(myRole: WorkspaceRole): boolean {
  return myRole === Roles.OWNER || myRole === Roles.ADMIN;
}

export function canManagePolicies(myRole: WorkspaceRole): boolean {
  return myRole === Roles.OWNER || myRole === Roles.ADMIN;
}

export function rolesICanAssign(
  myRole: WorkspaceRole,
  targetRole: WorkspaceRole,
): readonly WorkspaceRole[] {
  if (myRole === Roles.OWNER) {
    return ROLE_VALUES;
  }
  if (myRole === Roles.ADMIN) {
    return targetRole === Roles.OWNER ? [] : INVITE_ROLE_VALUES;
  }
  return [];
}

export function canRemove(myRole: WorkspaceRole, targetRole: WorkspaceRole): boolean {
  if (myRole === Roles.OWNER) {
    return true;
  }
  if (myRole === Roles.ADMIN) {
    return targetRole !== Roles.OWNER;
  }
  return false;
}
