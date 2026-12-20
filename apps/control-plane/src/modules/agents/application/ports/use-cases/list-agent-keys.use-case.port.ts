import type { PageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentKeySummary } from "./create-agent-key.use-case.port.ts";

export interface ListAgentKeysInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  agentId: string;
  page?: number;
  limit?: number;
}

export interface ListAgentKeysResult extends PageInfo {
  items: AgentKeySummary[];
}

export interface ListAgentKeys {
  execute(input: ListAgentKeysInput): Promise<ListAgentKeysResult>;
}

export const LIST_AGENT_KEYS = Symbol("ListAgentKeys");
