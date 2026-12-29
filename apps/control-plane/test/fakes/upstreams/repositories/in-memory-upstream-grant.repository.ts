import type {
  IGrantedAgent,
  IUpstreamGrantRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/upstream-grant.repository.port.ts";
import type { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryUpstreamGrantRepository implements IUpstreamGrantRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  countFor(upstreamId: UpstreamId): Promise<number> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const count = this.#store.grants.filter(
      (grant) => grant.upstreamId === upstreamId.value && !grant.agentArchived,
    );
    return Promise.resolve(count.length);
  }

  grantedAgents(upstreamId: UpstreamId): Promise<IGrantedAgent[]> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const agents = this.#store.grants
      .filter((grant) => grant.upstreamId === upstreamId.value && !grant.agentArchived)
      .map((grant) => ({ agentId: grant.agentId, agentName: grant.agentName }));
    return Promise.resolve(agents);
  }
}
