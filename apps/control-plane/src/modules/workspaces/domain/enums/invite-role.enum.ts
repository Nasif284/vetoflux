import { Roles } from "./role.enum.ts";

export const InviteRoles = Object.freeze({
  ADMIN: Roles.ADMIN,
  APPROVER: Roles.APPROVER,
  VIEWER: Roles.VIEWER,
} as const);

export type InviteRoleName = (typeof InviteRoles)[keyof typeof InviteRoles];

export const INVITE_ROLE_VALUES: readonly InviteRoleName[] = Object.freeze(
  Object.values(InviteRoles),
);
