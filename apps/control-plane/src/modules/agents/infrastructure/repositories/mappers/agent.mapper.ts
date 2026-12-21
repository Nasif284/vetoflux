import type { Agent as AgentRow } from "../../../../../generated/prisma/client.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { Agent } from "../../../domain/entities/agent.entity.ts";
import { AGENT_ENVIRONMENT_VALUES } from "../../../domain/enums/agent-environment.enum.ts";
import { AGENT_STATUS_VALUES } from "../../../domain/enums/agent-status.enum.ts";
import { AgentDescription } from "../../../domain/value-objects/agent-description.value-object.ts";
import { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";
import { AgentLimits } from "../../../domain/value-objects/agent-limits.value-object.ts";
import { AgentName } from "../../../domain/value-objects/agent-name.value-object.ts";
import { oneOf, safeNumber } from "./stored-value.ts";

export const AgentMapper = {
  toDomain(row: AgentRow): Agent {
    try {
      if (row.createdBy === null || row.updatedBy === null) {
        throw new Error("Agent has no creator or updater.");
      }
      return Agent.restore({
        id: AgentId.create(row.id),
        workspaceId: WorkspaceId.create(row.workspaceId),
        name: AgentName.create(row.name),
        description: AgentDescription.create(row.description ?? ""),
        environment: oneOf(AGENT_ENVIRONMENT_VALUES, row.environment, "environment"),
        status: oneOf(AGENT_STATUS_VALUES, row.status, "status"),
        limits: AgentLimits.create({
          dailyBudgetMicros: safeNumber(row.dailyBudgetMicros, "daily_budget_micros"),
          sessionBudgetMicros: safeNumber(row.sessionBudgetMicros, "session_budget_micros"),
          maxIdenticalCalls: row.maxIdenticalCalls,
          loopWindowSeconds: row.loopWindowSeconds,
          maxCallsPerMinute: row.maxCallsPerMinute,
          maxCallsPerDay: row.maxCallsPerDay,
        }),
        createdBy: UserId.create(row.createdBy),
        updatedBy: UserId.create(row.updatedBy),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        archivedAt: row.archivedAt,
        version: row.version,
      });
    } catch (error) {
      throw new Error("A stored agent row is not valid.", { cause: error });
    }
  },
};
