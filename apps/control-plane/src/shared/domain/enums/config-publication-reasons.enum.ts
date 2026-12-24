export const ConfigPublicationReasons = Object.freeze({
  KEY_CREATED: "key_created",
  KEY_REVOKED: "key_revoked",
  AGENT_CHANGED: "agent_changed",
  UPSTREAM_CHANGED: "upstream_changed",
  TOOL_CHANGED: "tool_changed",
  TOOL_APPROVED: "tool_approved",
  POLICY_PUBLISHED: "policy_published",
  MANUAL: "manual",
} as const);

export type ConfigPublicationReason =
  (typeof ConfigPublicationReasons)[keyof typeof ConfigPublicationReasons];

export const CONFIG_PUBLICATION_REASON_VALUES: readonly ConfigPublicationReason[] = Object.freeze(
  Object.values(ConfigPublicationReasons),
);
