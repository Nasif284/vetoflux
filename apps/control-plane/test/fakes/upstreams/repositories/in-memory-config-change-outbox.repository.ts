import type {
  IConfigChange,
  IConfigChangeOutboxRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryConfigChangeOutboxRepository implements IConfigChangeOutboxRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  record(change: IConfigChange): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.configChanges.push({ ...change, changedFields: [...change.changedFields] });
    return Promise.resolve();
  }
}
