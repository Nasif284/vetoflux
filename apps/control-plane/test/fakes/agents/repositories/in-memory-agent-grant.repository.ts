import type {
  IAgentGrantRepository,
  IAgentGrantWithUpstreamName,
  IGrantUsage,
} from "../../../../src/modules/agents/application/ports/repositories/agent-grant.repository.port.ts";
import { AgentGrant } from "../../../../src/modules/agents/domain/entities/agent-grant.entity.ts";
import type { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import type { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryAgentsStore, IStoredAgentGrant } from "./in-memory-agents-store.ts";

function isPair(stored: IStoredAgentGrant, agentId: AgentId, upstreamId: UpstreamId): boolean {
  return stored.grant.agentId.equals(agentId) && stored.grant.upstreamId.equals(upstreamId);
}

export class InMemoryAgentGrantRepository implements IAgentGrantRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;
  calls = 0;
  /** Counted on top of the stored grants, so a test need not store thousands. */
  extraUsage: IGrantUsage = { grants: 0, toolNames: 0 };

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  findFor(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const found = this.#store.grants.find((stored) => isPair(stored, agentId, upstreamId));
    return Promise.resolve(found?.grant ?? null);
  }

  upsert(grant: AgentGrant): Promise<AgentGrant> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const upstream = this.#store.upstreams.find(
      (candidate) =>
        candidate.id === grant.upstreamId.value &&
        candidate.workspaceId === grant.workspaceId.value,
    );
    if (upstream === undefined) {
      return Promise.reject(new Error("Foreign key violation: unknown upstream"));
    }
    const existing = this.#store.grants.find((stored) =>
      isPair(stored, grant.agentId, grant.upstreamId),
    );
    const stored = AgentGrant.restore({
      id: existing?.grant.id ?? grant.id,
      workspaceId: grant.workspaceId,
      agentId: grant.agentId,
      upstreamId: grant.upstreamId,
      toolScope: grant.toolScope,
      allowedToolNames: grant.allowedToolNames,
      allowedModels: grant.allowedModels,
      maxOutputTokens: grant.maxOutputTokens,
      createdBy: existing?.grant.createdBy ?? grant.createdBy,
      createdAt: existing?.grant.createdAt ?? grant.createdAt,
      updatedAt: grant.updatedAt,
    });
    const entry = { grant: stored, upstreamName: upstream.name };
    this.#store.grants =
      existing === undefined
        ? [...this.#store.grants, entry]
        : this.#store.grants.map((candidate) => (candidate === existing ? entry : candidate));
    return Promise.resolve(stored);
  }

  usageIn(workspaceId: WorkspaceId): Promise<IGrantUsage> {
    const live = this.#store.grants.filter(
      ({ grant }) =>
        grant.workspaceId.equals(workspaceId) &&
        this.#store.agents.get(grant.agentId.value)?.isArchived() === false,
    );
    const names = live.reduce((sum, { grant }) => sum + grant.allowedToolNames.values.length, 0);
    return Promise.resolve({
      grants: live.length + this.extraUsage.grants,
      toolNames: names + this.extraUsage.toolNames,
    });
  }

  remove(agentId: AgentId, upstreamId: UpstreamId): Promise<AgentGrant | null> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const existing = this.#store.grants.find((stored) => isPair(stored, agentId, upstreamId));
    if (existing === undefined) {
      return Promise.resolve(null);
    }
    this.#store.grants = this.#store.grants.filter((stored) => stored !== existing);
    return Promise.resolve(existing.grant);
  }

  listByAgentWithUpstreamNames(agentId: AgentId): Promise<IAgentGrantWithUpstreamName[]> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const grants = this.#store.grants
      .filter((stored) => stored.grant.agentId.equals(agentId))
      .map((stored) => ({ grant: stored.grant, upstreamName: stored.upstreamName }));
    return Promise.resolve(grants);
  }
}
