import type {
  InviteEmail,
  InviteEmailOutboxRepository,
} from "../../../../src/modules/workspaces/application/ports/repositories/invite-email-outbox.repository.port.ts";
import type { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

interface ClockLike {
  now(): Date;
}

// The real table stamps `created_at` itself; here the given clock stands in for the database.
export class InMemoryInviteEmailOutboxRepository implements InviteEmailOutboxRepository {
  readonly #store: InMemoryWorkspacesStore;
  readonly #clock: ClockLike;
  #failure: Error | null = null;

  constructor(store: InMemoryWorkspacesStore, clock: ClockLike) {
    this.#store = store;
    this.#clock = clock;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  /** Adds a row as if it had been queued at `queuedAt`, for rate-limit tests. */
  seedQueued(email: InviteEmail, queuedAt: Date): void {
    this.#store.inviteEmails.push({ email: { ...email }, queuedAt: new Date(queuedAt.getTime()) });
  }

  enqueueInviteEmail(email: InviteEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.#store.inviteEmails.push({ email: { ...email }, queuedAt: this.#clock.now() });
    return Promise.resolve();
  }

  countQueuedSince(workspaceId: WorkspaceId, since: Date): Promise<number> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const count = this.#store.inviteEmails.filter(
      (row) =>
        row.email.workspaceId.equals(workspaceId) && row.queuedAt.getTime() >= since.getTime(),
    ).length;
    return Promise.resolve(count);
  }
}
