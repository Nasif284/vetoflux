import type {
  ToolChange,
  ToolChangeOutboxRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/tool-change-outbox.repository.port.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryToolChangeOutboxRepository implements ToolChangeOutboxRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  record(changes: readonly ToolChange[]): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.toolChanges.push(...changes.map((change) => ({ ...change })));
    return Promise.resolve();
  }
}
