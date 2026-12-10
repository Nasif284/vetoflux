import type {
  InviteTokenRepositories,
  NewWorkspaceRepositories,
  UserRepositories,
  WorkspaceRepositories,
  WorkspacesTransaction,
} from "../../../../src/modules/workspaces/application/ports/services/workspaces-transaction.port.ts";
import type { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { InMemoryConfigChangeOutboxRepository } from "../repositories/in-memory-config-change-outbox.repository.ts";
import { InMemoryIdempotencyKeyRepository } from "../repositories/in-memory-idempotency-key.repository.ts";
import { InMemoryInviteEmailOutboxRepository } from "../repositories/in-memory-invite-email-outbox.repository.ts";
import { InMemoryInviteRepository } from "../repositories/in-memory-invite.repository.ts";
import { InMemoryMemberProfileRepository } from "../repositories/in-memory-member-profile.repository.ts";
import { InMemoryMembershipRepository } from "../repositories/in-memory-membership.repository.ts";
import { InMemoryWorkspaceRepository } from "../repositories/in-memory-workspace.repository.ts";
import type { InMemoryWorkspacesStore } from "../repositories/in-memory-workspaces-store.ts";

// Restores the store when `work` rejects, so a test can prove that nothing was written.
export class InMemoryWorkspacesTransaction implements WorkspacesTransaction {
  /** `[workspaceId, userId]` given to `asNewWorkspace`, in order. */
  readonly newWorkspacesSeen: [WorkspaceId, UserId][] = [];
  /** Users given to `asUser`, in order. */
  readonly usersSeen: UserId[] = [];
  /** `[userId, tokenHash]` given to `asInviteToken`, in order. */
  readonly inviteTokensSeen: [UserId, TokenHash][] = [];
  /** Scopes given to `asWorkspace`, in order. */
  readonly workspacesSeen: { workspaceId: WorkspaceId; userId: UserId }[] = [];
  readonly #store: InMemoryWorkspacesStore;
  // Public, so a test can make one repository fail (for example `configChanges.failWith`).
  readonly repositories: {
    workspaces: InMemoryWorkspaceRepository;
    memberships: InMemoryMembershipRepository;
    configChanges: InMemoryConfigChangeOutboxRepository;
    idempotencyKeys: InMemoryIdempotencyKeyRepository;
    memberProfiles: InMemoryMemberProfileRepository;
    invites: InMemoryInviteRepository;
    inviteEmails: InMemoryInviteEmailOutboxRepository;
  };

  // True while a `work` callback runs, so a test can prove something happened outside any transaction.
  isOpen = false;

  // `clock` stamps queued invite emails, as the database's `now()` would.
  constructor(store: InMemoryWorkspacesStore, clock: { now(): Date } = { now: () => new Date() }) {
    this.#store = store;
    this.repositories = {
      workspaces: new InMemoryWorkspaceRepository(store),
      memberships: new InMemoryMembershipRepository(store),
      configChanges: new InMemoryConfigChangeOutboxRepository(store),
      idempotencyKeys: new InMemoryIdempotencyKeyRepository(store),
      memberProfiles: new InMemoryMemberProfileRepository(store),
      invites: new InMemoryInviteRepository(store),
      inviteEmails: new InMemoryInviteEmailOutboxRepository(store, clock),
    };
  }

  asUser<T>(userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T> {
    this.usersSeen.push(userId);
    return this.#run(work);
  }

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: WorkspaceRepositories) => Promise<T>,
  ): Promise<T> {
    this.workspacesSeen.push({ ...scope });
    return this.#run(work);
  }

  asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: NewWorkspaceRepositories) => Promise<T>,
  ): Promise<T> {
    this.newWorkspacesSeen.push([workspaceId, userId]);
    return this.#run(work);
  }

  asInviteToken<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: InviteTokenRepositories) => Promise<T>,
  ): Promise<T> {
    this.inviteTokensSeen.push([userId, tokenHash]);
    return this.#run(work);
  }

  async #run<T>(
    work: (
      repositories: NewWorkspaceRepositories & WorkspaceRepositories & InviteTokenRepositories,
    ) => Promise<T>,
  ): Promise<T> {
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
