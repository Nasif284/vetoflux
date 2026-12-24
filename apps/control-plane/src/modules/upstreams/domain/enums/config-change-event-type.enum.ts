export const ConfigChangeEventTypes = Object.freeze({
  UPSTREAM_CREATED: "upstream.created",
  UPSTREAM_UPDATED: "upstream.updated",
  UPSTREAM_ARCHIVED: "upstream.archived",
  CREDENTIAL_ROTATED: "credential.rotated",
  TOOL_UPDATED: "tool.updated",
} as const);

export type ConfigChangeEventType =
  (typeof ConfigChangeEventTypes)[keyof typeof ConfigChangeEventTypes];

export const CONFIG_CHANGE_EVENT_TYPE_VALUES: readonly ConfigChangeEventType[] = Object.freeze(
  Object.values(ConfigChangeEventTypes),
);
