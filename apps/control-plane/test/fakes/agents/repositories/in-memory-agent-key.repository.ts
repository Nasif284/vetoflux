import type { AgentKeyRepository } from "../../../../src/modules/agents/application/ports/repositories/agent-key.repository.port.ts";
import type { AgentKey } from "../../../../src/modules/agents/domain/entities/agent-key.entity.ts";
import type { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import { copyAgentKey, type InMemoryAgentsStore } from "./in-memory-agents-store.ts";

export class InMemoryAgentKeyRepository implements AgentKeyRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  listActiveByAgent(agentId: AgentId, now: Date): Promise<AgentKey[]> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const active = this.#store.keys
      .filter((stored) => stored.key.agentId.equals(agentId) && stored.key.isActiveAt(now))
      .map((stored) => copyAgentKey(stored.key));
    return Promise.resolve(active);
  }

  markRevoked(key: AgentKey): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const index = this.#store.keys.findIndex((stored) => stored.key.id.equals(key.id));
    const stored = this.#store.keys[index];
    if (stored === undefined) {
      return Promise.reject(new Error("Unknown key id"));
    }
    // The same rule as the one-way policy: a revoked row is never changed again.
    if (stored.key.revokedAt !== null || key.revokedAt === null) {
      return Promise.reject(new Error("Revoke-once policy refused the update"));
    }
    this.#store.keys = this.#store.keys.map((entry, at) =>
      at === index ? { key: copyAgentKey(key), hash: entry.hash } : entry,
    );
    return Promise.resolve();
  }
}
