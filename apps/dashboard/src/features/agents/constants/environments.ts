import type { AgentEnvironment } from "../interfaces/agents.interfaces.ts";

export const Environments = {
  PRODUCTION: "production",
  STAGING: "staging",
  DEVELOPMENT: "development",
} as const satisfies Record<string, AgentEnvironment>;

export const ENVIRONMENT_OPTIONS = Object.values(Environments).map((value) => ({
  value,
  label: value,
}));
