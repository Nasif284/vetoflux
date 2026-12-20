import type { AgentLimitsInput } from "../../domain/value-objects/agent-limits.value-object.ts";
import type { AgentLimitsFields } from "../ports/use-cases/create-agent.use-case.port.ts";

// Picks only the limit fields; a missing field stays undefined, which the limits read as "not given".
export function agentLimitsPatch(input: Partial<AgentLimitsFields>): Partial<AgentLimitsInput> {
  return {
    dailyBudgetMicros: input.dailyBudgetMicros,
    sessionBudgetMicros: input.sessionBudgetMicros,
    maxIdenticalCalls: input.maxIdenticalCalls,
    loopWindowSeconds: input.loopWindowSeconds,
    maxCallsPerMinute: input.maxCallsPerMinute,
    maxCallsPerDay: input.maxCallsPerDay,
  };
}
