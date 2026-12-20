import type {
  AgentRepository,
  AgentsPage,
} from "../../../../src/modules/agents/application/ports/repositories/agent.repository.port.ts";
import type { Agent } from "../../../../src/modules/agents/domain/entities/agent.entity.ts";
import {
  AgentListFilters,
  type AgentListFilter,
} from "../../../../src/modules/agents/domain/enums/agent-list-filter.enum.ts";
import { AgentsErrors } from "../../../../src/modules/agents/domain/errors/agents.errors.ts";
import type { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import type { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { copyAgent, type InMemoryAgentsStore } from "./in-memory-agents-store.ts";

function matches(agent: Agent, status: AgentListFilter | null): boolean {
  if (status === AgentListFilters.ARCHIVED) {
    return agent.isArchived();
  }
  if (agent.isArchived()) {
    return false;
  }
  return status === null || agent.status === status;
}

export class InMemoryAgentRepository implements AgentRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;
  readonly lockedIds: string[] = [];
  /** Counts every call, so a test can prove nothing was read or written. */
  calls = 0;

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  insert(agent: Agent): Promise<void> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const existing of this.#store.agents.values()) {
      const sameWorkspace = existing.workspaceId.equals(agent.workspaceId);
      if (sameWorkspace && !existing.isArchived() && existing.name.equals(agent.name)) {
        return Promise.reject(AgentsErrors.agentNameTaken());
      }
    }
    if (this.#store.agents.has(agent.id.value)) {
      return Promise.reject(new Error("Duplicate agent id"));
    }
    this.#store.agents.set(agent.id.value, copyAgent(agent));
    return Promise.resolve();
  }

  findById(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#find(workspaceId, id));
  }

  findForUpdate(workspaceId: WorkspaceId, id: AgentId): Promise<Agent | null> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.lockedIds.push(id.value);
    return Promise.resolve(this.#find(workspaceId, id));
  }

  list(
    workspaceId: WorkspaceId,
    filter: { status: AgentListFilter | null },
    pagination: Pagination,
  ): Promise<AgentsPage> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const matching = [...this.#store.agents.values()]
      .filter((agent) => agent.workspaceId.equals(workspaceId))
      .filter((agent) => matches(agent, filter.status))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const items = matching
      .slice(pagination.offset, pagination.offset + pagination.limit)
      .map((agent) => copyAgent(agent));
    return Promise.resolve({ items, totalItems: matching.length });
  }

  update(agent: Agent): Promise<void> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    if (!this.#store.agents.has(agent.id.value)) {
      return Promise.reject(new Error("Unknown agent id"));
    }
    this.#store.agents.set(agent.id.value, copyAgent(agent));
    return Promise.resolve();
  }

  #find(workspaceId: WorkspaceId, id: AgentId): Agent | null {
    const stored = this.#store.agents.get(id.value);
    if (stored === undefined || !stored.workspaceId.equals(workspaceId)) {
      return null;
    }
    return copyAgent(stored);
  }
}
