import type {
  NewCredentialVersion,
  UpstreamCredentialRepository,
} from "../../../../src/modules/upstreams/application/ports/repositories/upstream-credential.repository.port.ts";
import { CredentialVersion } from "../../../../src/modules/upstreams/domain/entities/credential-version.entity.ts";
import type { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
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
    const forUpstream = this.#forUpstream(credential.upstreamId);
    // The same rules as the unique indexes: one row per version, one current row per upstream.
    if (forUpstream.some((stored) => stored.metadata.version === credential.metadata.version)) {
      return Promise.reject(new Error("Duplicate credential version"));
    }
    if (credential.metadata.isCurrent && forUpstream.some((stored) => stored.metadata.isCurrent)) {
      return Promise.reject(new Error("Two current credentials"));
    }
    this.#store.credentials.push({ ...credential, sealed: { ...credential.sealed } });
    return Promise.resolve();
  }

  currentFor(upstreamId: UpstreamId): Promise<CredentialVersion | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const current = this.#forUpstream(upstreamId).find((stored) => stored.metadata.isCurrent);
    return Promise.resolve(current?.metadata ?? null);
  }

  latestFor(upstreamId: UpstreamId): Promise<CredentialVersion | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    let latest: CredentialVersion | null = null;
    for (const stored of this.#forUpstream(upstreamId)) {
      if (latest === null || stored.metadata.version > latest.version) {
        latest = stored.metadata;
      }
    }
    return Promise.resolve(latest);
  }

  retireCurrent(upstreamId: UpstreamId): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.credentials = this.#store.credentials.map((stored) => {
      if (!stored.upstreamId.equals(upstreamId) || !stored.metadata.isCurrent) {
        return stored;
      }
      const { metadata } = stored;
      return {
        ...stored,
        metadata: CredentialVersion.restore({
          version: metadata.version,
          hint: metadata.hint,
          kekId: metadata.kekId,
          isCurrent: false,
          createdAt: metadata.createdAt,
        }),
      };
    });
    return Promise.resolve();
  }

  #forUpstream(upstreamId: UpstreamId): NewCredentialVersion[] {
    return this.#store.credentials.filter((stored) => stored.upstreamId.equals(upstreamId));
  }
}
