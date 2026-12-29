import type {
  IConfigChange,
  IConfigChangeOutboxRepository,
} from "../../../../src/modules/agents/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { InMemoryAgentsStore } from "./in-memory-agents-store.ts";

export class InMemoryConfigChangeOutboxRepository implements IConfigChangeOutboxRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryAgentsStore) {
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
