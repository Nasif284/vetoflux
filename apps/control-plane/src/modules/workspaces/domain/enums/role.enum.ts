// The same list as the ck_memberships__role CHECK.
export const Roles = Object.freeze({
  OWNER: "owner",
  ADMIN: "admin",
  APPROVER: "approver",
  VIEWER: "viewer",
} as const);

export type RoleName = (typeof Roles)[keyof typeof Roles];

export const ROLE_VALUES: readonly RoleName[] = Object.freeze(Object.values(Roles));
