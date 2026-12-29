import type { IAgentLimitsInput } from "../../domain/value-objects/agent-limits.value-object.ts";
import type { IAgentLimitsFields } from "../ports/use-cases/create-agent.use-case.port.ts";

export function agentLimitsPatch(input: Partial<IAgentLimitsFields>): Partial<IAgentLimitsInput> {
  return {
    dailyBudgetMicros: input.dailyBudgetMicros,
    sessionBudgetMicros: input.sessionBudgetMicros,
    maxIdenticalCalls: input.maxIdenticalCalls,
    loopWindowSeconds: input.loopWindowSeconds,
    maxCallsPerMinute: input.maxCallsPerMinute,
    maxCallsPerDay: input.maxCallsPerDay,
  };
}
