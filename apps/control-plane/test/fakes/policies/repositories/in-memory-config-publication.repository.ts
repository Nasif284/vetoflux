import type { IConfigPublicationRepository } from "../../../../src/modules/policies/application/ports/repositories/config-publication.repository.port.ts";
import type { ConfigPublicationReason } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import type { InMemoryPoliciesStore } from "./in-memory-policies-store.ts";

export class InMemoryConfigPublicationRepository implements IConfigPublicationRepository {
  readonly #store: InMemoryPoliciesStore;
  #failure: Error | null = null;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  request(reason: ConfigPublicationReason): Promise<bigint> {
    this.#store.calls.push("configPublications.request");
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.configVersion += 1n;
    this.#store.publications.push({ reason, configVersion: this.#store.configVersion });
    return Promise.resolve(this.#store.configVersion);
  }
}
