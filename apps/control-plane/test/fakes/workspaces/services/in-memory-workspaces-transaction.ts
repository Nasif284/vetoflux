import type {
  NewWorkspaceRepositories,
  WorkspacesTransaction,
} from "../../../../src/modules/workspaces/application/ports/services/workspaces-transaction.port.ts";
import type { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { InMemoryConfigChangeOutboxRepository } from "../repositories/in-memory-config-change-outbox.repository.ts";
import { InMemoryIdempotencyKeyRepository } from "../repositories/in-memory-idempotency-key.repository.ts";
import { InMemoryMembershipRepository } from "../repositories/in-memory-membership.repository.ts";
import { InMemoryWorkspaceRepository } from "../repositories/in-memory-workspace.repository.ts";
import type { InMemoryWorkspacesStore } from "../repositories/in-memory-workspaces-store.ts";

// Restores the store when `work` rejects, so a test can prove that nothing was written.
export class InMemoryWorkspacesTransaction implements WorkspacesTransaction {
  /** `[workspaceId, userId]` given to `asNewWorkspace`, in order. */
  readonly newWorkspacesSeen: [WorkspaceId, UserId][] = [];
  readonly #store: InMemoryWorkspacesStore;
  // Public, so a test can make one repository fail (for example `configChanges.failWith`).
  readonly repositories: {
    workspaces: InMemoryWorkspaceRepository;
    memberships: InMemoryMembershipRepository;
    configChanges: InMemoryConfigChangeOutboxRepository;
    idempotencyKeys: InMemoryIdempotencyKeyRepository;
  };

  // True while a `work` callback runs, so a test can prove something happened outside any transaction.
  isOpen = false;

  constructor(store: InMemoryWorkspacesStore) {
    this.#store = store;
    this.repositories = {
      workspaces: new InMemoryWorkspaceRepository(store),
      memberships: new InMemoryMembershipRepository(store),
      configChanges: new InMemoryConfigChangeOutboxRepository(store),
      idempotencyKeys: new InMemoryIdempotencyKeyRepository(store),
    };
  }

  async asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: NewWorkspaceRepositories) => Promise<T>,
  ): Promise<T> {
    this.newWorkspacesSeen.push([workspaceId, userId]);
    const before = this.#store.snapshot();
    this.isOpen = true;
    try {
      return await work(this.repositories);
    } catch (error) {
      this.#store.restore(before);
      throw error;
    } finally {
      this.isOpen = false;
    }
  }
}
