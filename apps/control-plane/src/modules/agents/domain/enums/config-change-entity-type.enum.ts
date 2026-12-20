export const ConfigChangeEntityTypes = Object.freeze({
  AGENT: "agent",
  AGENT_KEY: "agent_key",
  AGENT_GRANT: "agent_grant",
} as const);

export type ConfigChangeEntityType =
  (typeof ConfigChangeEntityTypes)[keyof typeof ConfigChangeEntityTypes];

export const CONFIG_CHANGE_ENTITY_TYPE_VALUES: readonly ConfigChangeEntityType[] = Object.freeze(
  Object.values(ConfigChangeEntityTypes),
);
