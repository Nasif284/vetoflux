import type {
  IUpstreamRepository,
  IUpstreamsPage,
  UpstreamSyncResult,
} from "../../../../src/modules/upstreams/application/ports/repositories/upstream.repository.port.ts";
import type { Upstream } from "../../../../src/modules/upstreams/domain/entities/upstream.entity.ts";
import type { UpstreamKind } from "../../../../src/modules/upstreams/domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../../../src/modules/upstreams/domain/enums/upstream-status.enum.ts";
import { UpstreamsErrors } from "../../../../src/modules/upstreams/domain/errors/upstreams.errors.ts";
import type { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { copyUpstream, type InMemoryUpstreamsStore } from "./in-memory-upstreams-store.ts";

export class InMemoryUpstreamRepository implements IUpstreamRepository {
  readonly #store: InMemoryUpstreamsStore;
  #failure: Error | null = null;
  readonly lockedIds: string[] = [];

  constructor(store: InMemoryUpstreamsStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  insert(upstream: Upstream): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    for (const existing of this.#store.upstreams.values()) {
      const sameWorkspace = existing.workspaceId.equals(upstream.workspaceId);
      if (sameWorkspace && !existing.isArchived() && existing.name.equals(upstream.name)) {
        return Promise.reject(UpstreamsErrors.upstreamNameTaken());
      }
    }
    if (this.#store.upstreams.has(upstream.id.value)) {
      return Promise.reject(new Error("Duplicate upstream id"));
    }
    this.#store.upstreams.set(upstream.id.value, copyUpstream(upstream));
    return Promise.resolve();
  }

  findById(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#find(workspaceId, id));
  }

  findForUpdate(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.lockedIds.push(id.value);
    return Promise.resolve(this.#find(workspaceId, id));
  }

  list(
    workspaceId: WorkspaceId,
    filter: { kind: UpstreamKind | null },
    pagination: Pagination,
  ): Promise<IUpstreamsPage> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const matching = [...this.#store.upstreams.values()]
      .filter((upstream) => upstream.workspaceId.equals(workspaceId))
      .filter((upstream) => !upstream.isArchived())
      .filter((upstream) => filter.kind === null || upstream.kind === filter.kind)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const items = matching
      .slice(pagination.offset, pagination.offset + pagination.limit)
      .map((upstream) => ({
        upstream: copyUpstream(upstream),
        credential:
          this.#store.credentials.find(
            (stored) => stored.upstreamId.equals(upstream.id) && stored.metadata.isCurrent,
          )?.metadata ?? null,
      }));
    return Promise.resolve({ items, totalItems: matching.length });
  }

  update(upstream: Upstream): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    if (!this.#store.upstreams.has(upstream.id.value)) {
      return Promise.reject(new Error("Unknown upstream id"));
    }
    this.#store.upstreams.set(upstream.id.value, copyUpstream(upstream));
    return Promise.resolve();
  }

  markSyncResult(
    workspaceId: WorkspaceId,
    id: UpstreamId,
    result: UpstreamSyncResult,
  ): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const upstream = this.#find(workspaceId, id);
    if (upstream === null) {
      return Promise.reject(new Error("Unknown upstream id"));
    }
    const isSynced = result.outcome === "synced";
    const reached = isSynced ? UpstreamStatuses.ACTIVE : UpstreamStatuses.UNREACHABLE;
    const isDisabled = upstream.status === UpstreamStatuses.DISABLED;
    this.#store.upstreams.set(
      id.value,
      copyUpstream(upstream, {
        status: isDisabled ? UpstreamStatuses.DISABLED : reached,
        lastSyncedAt: isSynced ? result.syncedAt : upstream.lastSyncedAt,
      }),
    );
    if (isSynced) {
      this.#store.lastErrors.delete(id.value);
    } else {
      this.#store.lastErrors.set(id.value, result.failure);
    }
    return Promise.resolve();
  }

  #find(workspaceId: WorkspaceId, id: UpstreamId): Upstream | null {
    const stored = this.#store.upstreams.get(id.value);
    if (stored === undefined || !stored.workspaceId.equals(workspaceId)) {
      return null;
    }
    return copyUpstream(stored);
  }
}
