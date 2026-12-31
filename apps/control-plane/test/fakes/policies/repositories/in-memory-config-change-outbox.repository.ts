import type {
  IConfigChange,
  IConfigChangeOutboxRepository,
} from "../../../../src/modules/policies/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { InMemoryPoliciesStore } from "./in-memory-policies-store.ts";

export class InMemoryConfigChangeOutboxRepository implements IConfigChangeOutboxRepository {
  readonly #store: InMemoryPoliciesStore;
  #failure: Error | null = null;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  record(change: IConfigChange): Promise<void> {
    this.#store.calls.push("configChanges.record");
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.configChanges.push({ ...change, changedFields: [...change.changedFields] });
    return Promise.resolve();
  }
}
