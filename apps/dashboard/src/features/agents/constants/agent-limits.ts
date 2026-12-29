import type { IAgentLimits } from "../interfaces/agents.interfaces.ts";

export interface ILimitRange {
  readonly min: number;
  readonly max: number;
}

export const CALL_LIMIT_RANGES = {
  maxCallsPerDay: { min: 1, max: 10_000_000 },
  maxCallsPerMinute: { min: 1, max: 100_000 },
  maxIdenticalCalls: { min: 2, max: 20 },
  loopWindowSeconds: { min: 10, max: 3600 },
} as const satisfies Partial<Record<keyof IAgentLimits, ILimitRange>>;

export const NEW_AGENT_LIMITS = {
  maxCallsPerMinute: 600,
  maxIdenticalCalls: 3,
  loopWindowSeconds: 120,
} as const satisfies Partial<IAgentLimits>;
