import type {
  AgentKeyRepository,
  AgentKeysPage,
} from "../../../../src/modules/agents/application/ports/repositories/agent-key.repository.port.ts";
import type { AgentKey } from "../../../../src/modules/agents/domain/entities/agent-key.entity.ts";
import { AgentsErrors } from "../../../../src/modules/agents/domain/errors/agents.errors.ts";
import type { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import type { AgentKeyHash } from "../../../../src/modules/agents/domain/value-objects/agent-key-hash.value-object.ts";
import type { AgentKeyId } from "../../../../src/modules/agents/domain/value-objects/agent-key-id.value-object.ts";
import type { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { copyAgentKey, type InMemoryAgentsStore } from "./in-memory-agents-store.ts";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

export class InMemoryAgentKeyRepository implements AgentKeyRepository {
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

  insert(key: AgentKey, hash: AgentKeyHash): Promise<void> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    // The same rules as the primary key and the unique index on key_hash.
    if (this.#store.keys.some((stored) => stored.key.id.equals(key.id))) {
      return Promise.reject(new Error("Duplicate key id"));
    }
    if (this.#store.keys.some((stored) => sameBytes(stored.hash.bytes(), hash.bytes()))) {
      return Promise.reject(new Error("Duplicate key hash"));
    }
    this.#store.keys.push({ key: copyAgentKey(key), hash });
    return Promise.resolve();
  }

  countActiveAt(agentId: AgentId, now: Date): Promise<number> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#activeOf(agentId, now).length);
  }

  findById(workspaceId: WorkspaceId, id: AgentKeyId): Promise<AgentKey | null> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const stored = this.#store.keys.find((entry) => entry.key.id.equals(id));
    if (stored === undefined || !stored.key.workspaceId.equals(workspaceId)) {
      return Promise.resolve(null);
    }
    return Promise.resolve(copyAgentKey(stored.key));
  }

  listByAgent(agentId: AgentId, pagination: Pagination): Promise<AgentKeysPage> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const matching = this.#store.keys
      .filter((stored) => stored.key.agentId.equals(agentId))
      .map((stored) => stored.key)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const items = matching
      .slice(pagination.offset, pagination.offset + pagination.limit)
      .map((key) => copyAgentKey(key));
    return Promise.resolve({ items, totalItems: matching.length });
  }

  listActiveByAgent(agentId: AgentId, now: Date): Promise<AgentKey[]> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#activeOf(agentId, now).map((key) => copyAgentKey(key)));
  }

  markRevoked(key: AgentKey): Promise<void> {
    this.calls += 1;
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const index = this.#store.keys.findIndex((stored) => stored.key.id.equals(key.id));
    const stored = this.#store.keys[index];
    if (stored === undefined || key.revokedAt === null) {
      return Promise.reject(new Error("Unknown or unrevoked key"));
    }
    // The same rule as the one-way policy: a revoked row is never changed again.
    if (stored.key.revokedAt !== null) {
      return Promise.reject(AgentsErrors.keyAlreadyRevoked());
    }
    this.#store.keys = this.#store.keys.map((entry, at) =>
      at === index ? { key: copyAgentKey(key), hash: entry.hash } : entry,
    );
    return Promise.resolve();
  }

  #activeOf(agentId: AgentId, now: Date): AgentKey[] {
    return this.#store.keys
      .filter((stored) => stored.key.agentId.equals(agentId) && stored.key.isActiveAt(now))
      .map((stored) => stored.key);
  }
}
