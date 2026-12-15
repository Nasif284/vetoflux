export const ConfigChangeEntityTypes = Object.freeze({
  WORKSPACE: "workspace",
  MEMBERSHIP: "membership",
  INVITE: "invite",
} as const);

export type ConfigChangeEntityType =
  (typeof ConfigChangeEntityTypes)[keyof typeof ConfigChangeEntityTypes];
