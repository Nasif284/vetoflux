import type {
  ICurrentSealedCredential,
  ISealedCredentialRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/sealed-credential.repository.port.ts";
import type { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemorySealedCredentialRepository implements ISealedCredentialRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;
  #openWorkspace: WorkspaceId | null = null;
  #duringNextRead: (() => Promise<void>) | null = null;

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  /** Runs once in the middle of a read, as another request that commits at that moment. */
  duringNextRead(work: () => Promise<void>): void {
    this.#duringNextRead = work;
  }

  /** What row-level security does in the database; the transaction fake calls it. */
  openFor(workspaceId: WorkspaceId | null): void {
    this.#openWorkspace = workspaceId;
  }

  async currentFor(upstreamId: UpstreamId): Promise<ICurrentSealedCredential | null> {
    const openWorkspace = this.#openWorkspace;
    const work = this.#duringNextRead;
    this.#duringNextRead = null;
    await work?.();
    this.#openWorkspace = openWorkspace;
    if (this.#failure !== null) {
      throw this.#failure;
    }
    const upstream = this.#store.upstreams.get(upstreamId.value);
    if (this.#openWorkspace === null || !upstream?.workspaceId.equals(this.#openWorkspace)) {
      return null;
    }
    const current = this.#store.credentials.find(
      (stored) => stored.upstreamId.equals(upstreamId) && stored.metadata.isCurrent,
    );
    if (upstream.isArchived() || current === undefined) {
      return null;
    }
    return { version: current.metadata.version, sealed: { ...current.sealed } };
  }
}
