import { Roles } from "./role.enum.ts";

// Security: no OWNER, so a stray invite link never hands over a workspace (ck_invites__role).
export const InviteRoles = Object.freeze({
  ADMIN: Roles.ADMIN,
  APPROVER: Roles.APPROVER,
  VIEWER: Roles.VIEWER,
} as const);

export type InviteRoleName = (typeof InviteRoles)[keyof typeof InviteRoles];

export const INVITE_ROLE_VALUES: readonly InviteRoleName[] = Object.freeze(
  Object.values(InviteRoles),
);
