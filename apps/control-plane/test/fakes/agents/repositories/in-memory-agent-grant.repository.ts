import type {
  AgentGrantRepository,
  AgentGrantWithUpstreamName,
} from "../../../../src/modules/agents/application/ports/repositories/agent-grant.repository.port.ts";
import type { AgentId } from "../../../../src/modules/agents/domain/value-objects/agent-id.value-object.ts";
import type { InMemoryAgentsStore } from "./in-memory-agents-store.ts";

export class InMemoryAgentGrantRepository implements AgentGrantRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  listByAgentWithUpstreamNames(agentId: AgentId): Promise<AgentGrantWithUpstreamName[]> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const grants = this.#store.grants
      .filter((stored) => stored.grant.agentId.equals(agentId))
      .map((stored) => ({ grant: stored.grant, upstreamName: stored.upstreamName }));
    return Promise.resolve(grants);
  }
}
