import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentEnvironment } from "../../../domain/enums/agent-environment.enum.ts";
import type { AgentStatus } from "../../../domain/enums/agent-status.enum.ts";

/** The limit fields of an agent; on input, a missing field takes its default. */
export interface AgentLimitsFields {
  dailyBudgetMicros: number | null;
  sessionBudgetMicros: number | null;
  maxIdenticalCalls: number;
  loopWindowSeconds: number;
  maxCallsPerMinute: number;
  maxCallsPerDay: number | null;
}

export interface CreateAgentInput extends Partial<AgentLimitsFields> {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  name: string;
  description?: string;
  environment: AgentEnvironment;
}

/** An agent as callers see it; `archivedAt` is set once the agent is archived. */
export interface AgentSummary extends AgentLimitsFields {
  id: string;
  name: string;
  description: string;
  environment: AgentEnvironment;
  status: AgentStatus;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export type CreateAgentResult = AgentSummary;

export interface CreateAgent {
  execute(input: CreateAgentInput): Promise<CreateAgentResult>;
}

export const CREATE_AGENT = Symbol("CreateAgent");
