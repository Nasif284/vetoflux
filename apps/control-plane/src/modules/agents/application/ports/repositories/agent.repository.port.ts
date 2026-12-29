import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { Agent } from "../../../domain/entities/agent.entity.ts";
import type { AgentListFilter } from "../../../domain/enums/agent-list-filter.enum.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";

export interface IAgentsPage {
  items: Agent[];
  totalItems: number;
}

export interface IAgentRepository {
  insert(agent: Agent): Promise<void>;

  findById(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null>;

  findForUpdate(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null>;

  list(
    workspaceId: WorkspaceId,
    filter: { status: AgentListFilter | null },
    pagination: Pagination,
  ): Promise<IAgentsPage>;

  update(agent: Agent): Promise<void>;
}
