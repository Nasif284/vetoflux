import type {
  AgentGrantRepository,
  AgentGrantWithUpstreamName,
} from "../../../../src/modules/agents/application/ports/repositories/agent-grant.repository.port.ts";
import { AgentGrant } from "../../../../src/modules/agents/domain/entities/agent-grant.entity.ts";
import type { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import type { UpstreamId } from "../../../../src/modules/agents/domain/value-objects/upstream-id.value-object.ts";
import type { InMemoryAgentsStore, StoredAgentGrant } from "./in-memory-agents-store.ts";

function isPair(stored: StoredAgentGrant, agentId: AgentId, upstreamId: UpstreamId): boolean {
  return stored.grant.agentId.equals(agentId) && stored.grant.upstreamId.equals(upstreamId);
}

export class InMemoryAgentGrantRepository implements AgentGrantRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;
  /** Counts every call, so a test can prove nothing was read or written. */
  calls = 0;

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
    // The same rule as the composite foreign key: the upstream must exist in the workspace.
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
    // Like ON CONFLICT DO UPDATE: the row keeps its id and creation fields; settings are replaced.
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

  listByAgentWithUpstreamNames(agentId: AgentId): Promise<AgentGrantWithUpstreamName[]> {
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
