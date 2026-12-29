import { z } from "zod";
import { microsToDollars } from "../../../shared/lib/money.ts";
import { CALL_LIMIT_RANGES } from "../constants/agent-limits.ts";
import type { IAgentLimits } from "../interfaces/agents.interfaces.ts";
import { AGENT_FIELD_COPY } from "../messages/agent-field.messages.ts";
import {
  budgetSchema,
  optionalWholeNumberSchema,
  wholeNumberSchema,
} from "./agent-fields.schema.ts";

export function agentLimitsSchema(saved: IAgentLimits) {
  return z.object({
    dailyBudgetMicros: budgetSchema(AGENT_FIELD_COPY.budget, saved.dailyBudgetMicros),
    sessionBudgetMicros: budgetSchema(AGENT_FIELD_COPY.budget, saved.sessionBudgetMicros),
    maxCallsPerDay: optionalWholeNumberSchema(CALL_LIMIT_RANGES.maxCallsPerDay),
    maxCallsPerMinute: wholeNumberSchema(CALL_LIMIT_RANGES.maxCallsPerMinute),
    maxIdenticalCalls: wholeNumberSchema(CALL_LIMIT_RANGES.maxIdenticalCalls),
    loopWindowSeconds: wholeNumberSchema(CALL_LIMIT_RANGES.loopWindowSeconds),
  });
}

/** What the inputs hold; once parsed they are `AgentLimits`. */
export type AgentLimitsFormValues = z.input<ReturnType<typeof agentLimitsSchema>>;
export type AgentLimitsField = keyof AgentLimitsFormValues;

export function toAgentLimitsFormValues(limits: IAgentLimits): AgentLimitsFormValues {
  const budgetText = (micros: number | null) => (micros === null ? "" : microsToDollars(micros));
  return {
    dailyBudgetMicros: budgetText(limits.dailyBudgetMicros),
    sessionBudgetMicros: budgetText(limits.sessionBudgetMicros),
    maxCallsPerDay: limits.maxCallsPerDay === null ? "" : String(limits.maxCallsPerDay),
    maxCallsPerMinute: String(limits.maxCallsPerMinute),
    maxIdenticalCalls: String(limits.maxIdenticalCalls),
    loopWindowSeconds: String(limits.loopWindowSeconds),
  };
}
