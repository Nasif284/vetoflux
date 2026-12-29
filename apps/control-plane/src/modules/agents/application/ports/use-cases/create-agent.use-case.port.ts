import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentEnvironment } from "../../../domain/enums/agent-environment.enum.ts";
import type { AgentStatus } from "../../../domain/enums/agent-status.enum.ts";

export interface IAgentLimitsFields {
  dailyBudgetMicros: number | null;
  sessionBudgetMicros: number | null;
  maxIdenticalCalls: number;
  loopWindowSeconds: number;
  maxCallsPerMinute: number;
  maxCallsPerDay: number | null;
}

export interface ICreateAgentInput extends Partial<IAgentLimitsFields> {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  name: string;
  description?: string;
  environment: AgentEnvironment;
}

export interface IAgentSummary extends IAgentLimitsFields {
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

export type CreateAgentResult = IAgentSummary;

export interface ICreateAgent {
  execute(input: ICreateAgentInput): Promise<CreateAgentResult>;
}

export const CREATE_AGENT = Symbol("CreateAgent");
