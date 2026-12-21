import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolScope } from "../../../domain/enums/tool-scope.enum.ts";
import type { AgentSummary } from "./create-agent.use-case.port.ts";

export interface GetAgentInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  agentId: string;
}

export interface GrantSummary {
  upstreamId: string;
  upstreamName: string;
  toolScope: ToolScope;
  allowedToolNames: string[];
  allowedModels: string[];
  maxOutputTokens: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Archived agents are returned too (they can be listed with `status=archived`). */
export interface GetAgentResult extends AgentSummary {
  grants: GrantSummary[];
}

export interface GetAgent {
  execute(input: GetAgentInput): Promise<GetAgentResult>;
}

export const GET_AGENT = Symbol("GetAgent");
