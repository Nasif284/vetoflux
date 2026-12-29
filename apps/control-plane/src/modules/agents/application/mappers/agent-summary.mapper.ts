import type { Agent } from "../../domain/entities/agent.entity.ts";
import type { IAgentSummary } from "../ports/use-cases/create-agent.use-case.port.ts";

export function toAgentSummary(agent: Agent): IAgentSummary {
  const { limits } = agent;
  return {
    id: agent.id.value,
    name: agent.name.value,
    description: agent.description.value,
    environment: agent.environment,
    status: agent.status,
    dailyBudgetMicros: limits.dailyBudgetMicros,
    sessionBudgetMicros: limits.sessionBudgetMicros,
    maxIdenticalCalls: limits.maxIdenticalCalls,
    loopWindowSeconds: limits.loopWindowSeconds,
    maxCallsPerMinute: limits.maxCallsPerMinute,
    maxCallsPerDay: limits.maxCallsPerDay,
    archivedAt: agent.archivedAt,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
    version: agent.version,
  };
}
