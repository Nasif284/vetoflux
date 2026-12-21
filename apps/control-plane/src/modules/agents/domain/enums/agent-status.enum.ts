export const AgentStatuses = Object.freeze({
  ACTIVE: "active",
  PAUSED: "paused",
} as const);

export type AgentStatus = (typeof AgentStatuses)[keyof typeof AgentStatuses];

export const AGENT_STATUS_VALUES: readonly AgentStatus[] = Object.freeze(
  Object.values(AgentStatuses),
);
