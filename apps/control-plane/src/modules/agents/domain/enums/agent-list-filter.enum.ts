export const AgentListFilters = Object.freeze({
  ACTIVE: "active",
  PAUSED: "paused",
  ARCHIVED: "archived",
} as const);

export type AgentListFilter = (typeof AgentListFilters)[keyof typeof AgentListFilters];

export const AGENT_LIST_FILTER_VALUES: readonly AgentListFilter[] = Object.freeze(
  Object.values(AgentListFilters),
);
