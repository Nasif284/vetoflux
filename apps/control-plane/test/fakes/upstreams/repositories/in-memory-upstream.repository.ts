import type { UpstreamRepository } from "../../../../src/modules/upstreams/application/ports/repositories/upstream.repository.port.ts";
import type { Upstream } from "../../../../src/modules/upstreams/domain/entities/upstream.entity.ts";
import { UpstreamsErrors } from "../../../../src/modules/upstreams/domain/errors/upstreams.errors.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryUpstreamRepository implements UpstreamRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  insert(upstream: Upstream): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const existing of this.#store.upstreams.values()) {
      const sameWorkspace = existing.workspaceId.equals(upstream.workspaceId);
      if (sameWorkspace && !existing.isArchived() && existing.name.equals(upstream.name)) {
        return Promise.reject(UpstreamsErrors.upstreamNameTaken());
      }
    }
    if (this.#store.upstreams.has(upstream.id.value)) {
      return Promise.reject(new Error("Duplicate upstream id"));
    }
    this.#store.upstreams.set(upstream.id.value, upstream);
    return Promise.resolve();
  }
}
