import type { IConfigPublicationRepository } from "../../../../src/modules/agents/application/ports/repositories/config-publication.repository.port.ts";
import type { ConfigPublicationReason } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import type { InMemoryAgentsStore } from "./in-memory-agents-store.ts";

export class InMemoryConfigPublicationRepository implements IConfigPublicationRepository {
  readonly #store: InMemoryAgentsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryAgentsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  request(reason: ConfigPublicationReason): Promise<bigint> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.configVersion += 1n;
    this.#store.publications.push({ reason, configVersion: this.#store.configVersion });
    return Promise.resolve(this.#store.configVersion);
  }
}
