export const AgentEnvironments = Object.freeze({
  PRODUCTION: "production",
  STAGING: "staging",
  DEVELOPMENT: "development",
} as const);

export type AgentEnvironment = (typeof AgentEnvironments)[keyof typeof AgentEnvironments];

export const AGENT_ENVIRONMENT_VALUES: readonly AgentEnvironment[] = Object.freeze(
  Object.values(AgentEnvironments),
);
