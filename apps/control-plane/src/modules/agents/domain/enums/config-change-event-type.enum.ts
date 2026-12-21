export const ConfigChangeEventTypes = Object.freeze({
  AGENT_CREATED: "agent.created",
  AGENT_UPDATED: "agent.updated",
  AGENT_ARCHIVED: "agent.archived",
  KEY_CREATED: "key.created",
  KEY_REVOKED: "key.revoked",
  GRANT_SET: "agent.grant_set",
  GRANT_REMOVED: "agent.grant_removed",
} as const);

export type ConfigChangeEventType =
  (typeof ConfigChangeEventTypes)[keyof typeof ConfigChangeEventTypes];

export const CONFIG_CHANGE_EVENT_TYPE_VALUES: readonly ConfigChangeEventType[] = Object.freeze(
  Object.values(ConfigChangeEventTypes),
);
