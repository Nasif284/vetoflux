import type {
  IInviteEmail,
  IInviteEmailOutboxRepository,
} from "../../../../src/modules/workspaces/application/ports/repositories/invite-email-outbox.repository.port.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { InMemoryWorkspacesStore } from "./in-memory-workspaces-store.ts";

interface IClockLike {
  now(): Date;
}

export class InMemoryInviteEmailOutboxRepository implements IInviteEmailOutboxRepository {
  readonly #store: InMemoryWorkspacesStore;
  readonly #clock: IClockLike;
  #failure: Error | null = null;

  constructor(store: InMemoryWorkspacesStore, clock: IClockLike) {
    this.#store = store;
    this.#clock = clock;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  seedQueued(email: IInviteEmail, queuedAt: Date): void {
    this.#store.inviteEmails.push({ email: { ...email }, queuedAt: new Date(queuedAt.getTime()) });
  }

  enqueueInviteEmail(email: IInviteEmail): Promise<void> {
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
