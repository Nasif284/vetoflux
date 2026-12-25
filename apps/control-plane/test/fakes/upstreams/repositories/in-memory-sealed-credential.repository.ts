import type {
  CurrentSealedCredential,
  SealedCredentialRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/sealed-credential.repository.port.ts";
import type { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemorySealedCredentialRepository implements SealedCredentialRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;
  #openWorkspace: WorkspaceId | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  /** What row-level security does in the database; the transaction fake calls it. */
  openFor(workspaceId: WorkspaceId | null): void {
    this.#openWorkspace = workspaceId;
  }

  currentFor(upstreamId: UpstreamId): Promise<CurrentSealedCredential | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const upstream = this.#store.upstreams.get(upstreamId.value);
    if (this.#openWorkspace === null || !upstream?.workspaceId.equals(this.#openWorkspace)) {
      return Promise.resolve(null);
    }
    const current = this.#store.credentials.find(
      (stored) => stored.upstreamId.equals(upstreamId) && stored.metadata.isCurrent,
    );
    if (upstream.isArchived() || current === undefined) {
      return Promise.resolve(null);
    }
    return Promise.resolve({ version: current.metadata.version, sealed: { ...current.sealed } });
  }
}
