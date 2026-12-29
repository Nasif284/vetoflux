import type { IPageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentListFilter } from "../../../domain/enums/agent-list-filter.enum.ts";
import type { IAgentSummary } from "./create-agent.use-case.port.ts";

export interface IListAgentsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  status?: AgentListFilter;
  page?: number;
  limit?: number;
}

export interface IListAgentsResult extends IPageInfo {
  items: IAgentSummary[];
}

export interface IListAgents {
  execute(input: IListAgentsInput): Promise<IListAgentsResult>;
}

export const LIST_AGENTS = Symbol("ListAgents");
