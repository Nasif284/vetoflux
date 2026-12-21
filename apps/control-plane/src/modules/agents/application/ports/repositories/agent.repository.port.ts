import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { Agent } from "../../../domain/entities/agent.entity.ts";
import type { AgentListFilter } from "../../../domain/enums/agent-list-filter.enum.ts";
import type { AgentId } from "../../../domain/value-objects/agent-id.value-object.ts";

export interface AgentsPage {
  items: Agent[];
  totalItems: number;
}

export interface AgentRepository {
  /** Throws `AgentsErrors.agentNameTaken()` when a live agent already has the name. */
  insert(agent: Agent): Promise<void>;

  /** Null when missing or in another workspace; archived agents are returned. */
  findById(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null>;

  /** As findById, and locks the row until the transaction ends. */
  findForUpdate(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null>;

  /** `status` null means active and paused agents (archived excluded). */
  list(
    workspaceId: WorkspaceId,
    filter: { status: AgentListFilter | null },
    pagination: Pagination,
  ): Promise<AgentsPage>;

  update(agent: Agent): Promise<void>;
}
