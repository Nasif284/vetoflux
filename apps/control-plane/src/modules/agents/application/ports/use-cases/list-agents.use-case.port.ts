import type { PageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentListFilter } from "../../../domain/enums/agent-list-filter.enum.ts";
import type { AgentSummary } from "./create-agent.use-case.port.ts";

/** Without `status`, active and paused agents are listed (archived excluded). */
export interface ListAgentsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  status?: AgentListFilter;
  page?: number;
  limit?: number;
}

export interface ListAgentsResult extends PageInfo {
  items: AgentSummary[];
}

export interface ListAgents {
  execute(input: ListAgentsInput): Promise<ListAgentsResult>;
}

export const LIST_AGENTS = Symbol("ListAgents");
