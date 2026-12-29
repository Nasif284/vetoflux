import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolScope } from "../../../domain/enums/tool-scope.enum.ts";
import type { IGrantSummary } from "./get-agent.use-case.port.ts";

export interface ISetAgentGrantInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  agentId: string;
  upstreamId: string;
  toolScope: ToolScope;
  allowedToolNames?: string[];
  allowedModels?: string[];
  maxOutputTokens?: number | null;
}

export type SetAgentGrantResult = IGrantSummary;

export interface ISetAgentGrant {
  execute(input: ISetAgentGrantInput): Promise<SetAgentGrantResult>;
}

export const SET_AGENT_GRANT = Symbol("SetAgentGrant");
