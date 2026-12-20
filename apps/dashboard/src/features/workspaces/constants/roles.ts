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

export const INVITE_ROLE_DESCRIPTIONS: Record<InviteRole, string> = {
  admin: "Agents, upstreams, rules, settings and members",
  approver: "Decides approvals in the groups they're added to",
  viewer: "Reads everything; can export the audit log",
};
