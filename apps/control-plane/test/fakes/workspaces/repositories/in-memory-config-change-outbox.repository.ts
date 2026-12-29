import type {
  IConfigChange,
  IConfigChangeOutboxRepository,
} from "../../../../src/modules/workspaces/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

export class InMemoryConfigChangeOutboxRepository implements IConfigChangeOutboxRepository {
  readonly #store: InMemoryWorkspacesStore;
  #failure: Error | null = null;

  constructor(store: InMemoryWorkspacesStore) {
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
