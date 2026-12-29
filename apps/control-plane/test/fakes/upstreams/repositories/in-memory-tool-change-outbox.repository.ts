import type {
  IToolChange,
  IToolChangeOutboxRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/tool-change-outbox.repository.port.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryToolChangeOutboxRepository implements IToolChangeOutboxRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  record(changes: readonly IToolChange[]): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.toolChanges.push(...changes.map((change) => ({ ...change })));
    return Promise.resolve();
  }
}
