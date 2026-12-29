import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentEnvironment } from "../../../domain/enums/agent-environment.enum.ts";
import type { AgentStatus } from "../../../domain/enums/agent-status.enum.ts";
import type { IAgentLimitsFields, IAgentSummary } from "./create-agent.use-case.port.ts";

export interface IUpdateAgentInput extends Partial<IAgentLimitsFields> {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  agentId: string;
  version: number;
  description?: string;
  environment?: AgentEnvironment;
  status?: AgentStatus;
}

export type UpdateAgentResult = IAgentSummary;

export interface IUpdateAgent {
  execute(input: IUpdateAgentInput): Promise<UpdateAgentResult>;
}

export const UPDATE_AGENT = Symbol("UpdateAgent");
