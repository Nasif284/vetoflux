import type { IPageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IAgentKeySummary } from "./create-agent-key.use-case.port.ts";

export interface IListAgentKeysInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  agentId: string;
  page?: number;
  limit?: number;
}

export interface IListAgentKeysResult extends IPageInfo {
  items: IAgentKeySummary[];
}

export interface IListAgentKeys {
  execute(input: IListAgentKeysInput): Promise<IListAgentKeysResult>;
}

export const LIST_AGENT_KEYS = Symbol("ListAgentKeys");
