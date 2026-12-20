export const AgentKeyStates = Object.freeze({
  ACTIVE: "active",
  EXPIRED: "expired",
  REVOKED: "revoked",
} as const);

export type AgentKeyState = (typeof AgentKeyStates)[keyof typeof AgentKeyStates];

export const AGENT_KEY_STATE_VALUES: readonly AgentKeyState[] = Object.freeze(
  Object.values(AgentKeyStates),
);
