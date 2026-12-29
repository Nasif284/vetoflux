import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ToolScope } from "../../../domain/enums/tool-scope.enum.ts";
import type { IAgentSummary } from "./create-agent.use-case.port.ts";

export interface IGetAgentInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  agentId: string;
}

export interface IGrantSummary {
  upstreamId: string;
  upstreamName: string;
  toolScope: ToolScope;
  allowedToolNames: string[];
  allowedModels: string[];
  maxOutputTokens: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IGetAgentResult extends IAgentSummary {
  grants: IGrantSummary[];
}

export interface IGetAgent {
  execute(input: IGetAgentInput): Promise<IGetAgentResult>;
}

export const GET_AGENT = Symbol("GetAgent");
