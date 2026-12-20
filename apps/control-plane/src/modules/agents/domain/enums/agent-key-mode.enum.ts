export const AgentKeyModes = Object.freeze({
  LIVE: "live",
  TEST: "test",
} as const);

export type AgentKeyMode = (typeof AgentKeyModes)[keyof typeof AgentKeyModes];

export const AGENT_KEY_MODE_VALUES: readonly AgentKeyMode[] = Object.freeze(
  Object.values(AgentKeyModes),
);
