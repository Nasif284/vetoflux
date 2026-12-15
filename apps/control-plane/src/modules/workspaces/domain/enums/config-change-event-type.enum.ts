// The workspace and membership event types written to the outbox (spec s4-workspaces Q15).
export const ConfigChangeEventTypes = Object.freeze({
  WORKSPACE_CREATED: "workspace.created",
  MEMBERSHIP_ADDED: "membership.added",
  MEMBERSHIP_ROLE_CHANGED: "membership.role_changed",
  MEMBERSHIP_REMOVED: "membership.removed",
  MEMBERSHIP_INVITED: "membership.invited",
  MEMBERSHIP_INVITE_CANCELLED: "membership.invite_cancelled",
} as const);

export type ConfigChangeEventType =
  (typeof ConfigChangeEventTypes)[keyof typeof ConfigChangeEventTypes];
