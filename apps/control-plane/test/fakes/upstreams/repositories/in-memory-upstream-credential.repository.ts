import type {
  NewCredentialVersion,
  UpstreamCredentialRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/upstream-credential.repository.port.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryUpstreamCredentialRepository implements UpstreamCredentialRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  insert(credential: NewCredentialVersion): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.credentials.push({ ...credential, sealed: { ...credential.sealed } });
    return Promise.resolve();
  }
}
