import type { IConfigPublicationRepository } from "../../../../src/modules/upstreams/application/ports/repositories/config-publication.repository.port.ts";
import type { ConfigPublicationReason } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryConfigPublicationRepository implements IConfigPublicationRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryUpstreamsStore) {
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
