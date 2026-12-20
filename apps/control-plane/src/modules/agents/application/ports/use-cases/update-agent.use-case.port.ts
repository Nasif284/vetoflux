import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentEnvironment } from "../../../domain/enums/agent-environment.enum.ts";
import type { AgentStatus } from "../../../domain/enums/agent-status.enum.ts";
import type { AgentLimitsFields, AgentSummary } from "./create-agent.use-case.port.ts";

/** No `name`: names appear in policy rules, so they never change (spec Q10). */
export interface UpdateAgentInput extends Partial<AgentLimitsFields> {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  agentId: string;
  version: number;
  description?: string;
  environment?: AgentEnvironment;
  status?: AgentStatus;
}

export type UpdateAgentResult = AgentSummary;

export interface UpdateAgent {
  execute(input: UpdateAgentInput): Promise<UpdateAgentResult>;
}

export const UPDATE_AGENT = Symbol("UpdateAgent");
