import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IRemoveAgentGrantInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  agentId: string;
  upstreamId: string;
}

export interface IRemoveAgentGrant {
  execute(input: IRemoveAgentGrantInput): Promise<void>;
}

export const REMOVE_AGENT_GRANT = Symbol("RemoveAgentGrant");
