import type { InviteRole, WorkspaceRole } from "../interfaces/workspaces.interfaces.ts";

export const Roles = {
  OWNER: "owner",
  ADMIN: "admin",
  APPROVER: "approver",
  VIEWER: "viewer",
} as const satisfies Record<string, WorkspaceRole>;

export const ROLE_VALUES: readonly WorkspaceRole[] = [
  Roles.OWNER,
  Roles.ADMIN,
  Roles.APPROVER,
  Roles.VIEWER,
];

export const INVITE_ROLE_VALUES: readonly InviteRole[] = [
  Roles.ADMIN,
  Roles.APPROVER,
  Roles.VIEWER,
];

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: "Owner",
  admin: "Admin",
  approver: "Approver",
  viewer: "Viewer",
};
