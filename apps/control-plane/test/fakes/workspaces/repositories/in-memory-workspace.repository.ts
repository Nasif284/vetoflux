import type { WorkspaceRepository } from "../../../../src/modules/workspaces/application/ports/repositories/workspace.repository.port.ts";
import type { Workspace } from "../../../../src/modules/workspaces/domain/entities/workspace.entity.ts";
import type { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";
import { WorkspacesErrors } from "../../../../src/modules/workspaces/domain/errors/workspaces.errors.ts";

export class InMemoryWorkspaceRepository implements WorkspaceRepository {
  readonly #store: InMemoryWorkspacesStore;
  #failure: Error | null = null;
  /** Workspace ids given to `lockById`, in order. */
  readonly lockedIds: string[] = [];

  constructor(store: InMemoryWorkspacesStore) {
    this.#store = store;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  add(workspace: Workspace): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    // Like the unique slug index, which sees every workspace whatever row-level security hides.
    for (const existing of this.#store.workspaces.values()) {
      if (existing.slug.equals(workspace.slug)) {
        return Promise.reject(WorkspacesErrors.slugTaken());
      }
    }
    if (this.#store.workspaces.has(workspace.id.value)) {
      return Promise.reject(new Error("Duplicate workspace id"));
    }
    this.#store.workspaces.set(workspace.id.value, workspace);
    return Promise.resolve();
  }

  findById(id: WorkspaceId): Promise<Workspace | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#store.workspaces.get(id.value) ?? null);
  }

  lockById(id: WorkspaceId): Promise<Workspace | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.lockedIds.push(id.value);
    return Promise.resolve(this.#store.workspaces.get(id.value) ?? null);
  }

  countCreatedBy(userId: UserId): Promise<number> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    let count = 0;
    for (const workspace of this.#store.workspaces.values()) {
      if (workspace.createdBy.equals(userId)) {
        count += 1;
      }
    }
    return Promise.resolve(count);
  }
}
