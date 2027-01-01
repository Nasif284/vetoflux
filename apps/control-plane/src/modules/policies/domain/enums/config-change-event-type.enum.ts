export const ConfigChangeEventTypes = Object.freeze({
  DRAFT_CREATED: "policy.draft_created",
  DRAFT_DISCARDED: "policy.draft_discarded",
  PUBLISHED: "policy.published",
} as const);

export type ConfigChangeEventType =
  (typeof ConfigChangeEventTypes)[keyof typeof ConfigChangeEventTypes];

export const CONFIG_CHANGE_EVENT_TYPE_VALUES: readonly ConfigChangeEventType[] = Object.freeze(
  Object.values(ConfigChangeEventTypes),
);
