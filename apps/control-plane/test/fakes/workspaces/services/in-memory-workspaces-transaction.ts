import { SharedErrors } from "../../../../src/shared/domain/errors/shared.errors.ts";
import { WorkspacesErrors } from "../../../../src/modules/workspaces/domain/errors/workspaces.errors.ts";
import type {
  IInviteTokenHolderRepositories,
  IInviteTokenRepositories,
  INewWorkspaceRepositories,
  IUserRepositories,
  IWorkspaceRepositories,
  IWorkspacesTransaction,
} from "../../../../src/modules/workspaces/application/ports/services/workspaces-transaction.port.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import type { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { InMemoryConfigChangeOutboxRepository } from "../repositories/in-memory-config-change-outbox.repository.ts";
import { InMemoryIdempotencyKeyRepository } from "../repositories/in-memory-idempotency-key.repository.ts";
import { InMemoryInviteEmailOutboxRepository } from "../repositories/in-memory-invite-email-outbox.repository.ts";
import { InMemoryInviteRepository } from "../repositories/in-memory-invite.repository.ts";
import { InMemoryInviterRepository } from "../repositories/in-memory-inviter.repository.ts";
import { InMemoryMemberProfileRepository } from "../repositories/in-memory-member-profile.repository.ts";
import { InMemoryMyInviteRepository } from "../repositories/in-memory-my-invite.repository.ts";
import { InMemoryMembershipRepository } from "../repositories/in-memory-membership.repository.ts";
import { InMemoryWorkspaceRepository } from "../repositories/in-memory-workspace.repository.ts";
import type { InMemoryWorkspacesStore } from "../repositories/in-memory-workspaces-store.ts";

export class InMemoryWorkspacesTransaction implements IWorkspacesTransaction {
  readonly newWorkspacesSeen: [WorkspaceId, UserId][] = [];
  readonly usersSeen: UserId[] = [];
  readonly inviteTokensSeen: [UserId, TokenHash][] = [];
  readonly inviteTokenHoldersSeen: TokenHash[] = [];
  readonly inviteSignUpsSeen: [UserId, TokenHash][] = [];
  #inviteSignUpScope: UserId | null = null;
  readonly workspacesSeen: { workspaceId: WorkspaceId; userId: UserId }[] = [];
  readonly #store: InMemoryWorkspacesStore;
  readonly repositories: {
    workspaces: InMemoryWorkspaceRepository;
    memberships: InMemoryMembershipRepository;
    configChanges: InMemoryConfigChangeOutboxRepository;
    idempotencyKeys: InMemoryIdempotencyKeyRepository;
    memberProfiles: InMemoryMemberProfileRepository;
    invites: InMemoryInviteRepository;
    inviteEmails: InMemoryInviteEmailOutboxRepository;
    myInvites: InMemoryMyInviteRepository;
    inviters: InMemoryInviterRepository;
  };

  isOpen = false;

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
      myInvites: new InMemoryMyInviteRepository(store, clock),
      inviters: new InMemoryInviterRepository(store),
    };
  }

  asUser<T>(userId: UserId, work: (repositories: IUserRepositories) => Promise<T>): Promise<T> {
    this.usersSeen.push(userId);
    this.repositories.myInvites.actAs(userId);
    return this.#run(work).finally(() => {
      this.repositories.myInvites.actAs(null);
    });
  }

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IWorkspaceRepositories) => Promise<T>,
  ): Promise<T> {
    this.workspacesSeen.push({ ...scope });
    return this.#run(work);
  }

  asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: INewWorkspaceRepositories) => Promise<T>,
  ): Promise<T> {
    this.newWorkspacesSeen.push([workspaceId, userId]);
    return this.#run(work);
  }

  asInviteToken<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: IInviteTokenRepositories) => Promise<T>,
  ): Promise<T> {
    this.inviteTokensSeen.push([userId, tokenHash]);
    return this.#run(work);
  }

  asInviteTokenHolder<T>(
    tokenHash: TokenHash,
    work: (repositories: IInviteTokenHolderRepositories) => Promise<T>,
  ): Promise<T> {
    this.inviteTokenHoldersSeen.push(tokenHash);
    this.repositories.inviters.hold(tokenHash);
    return this.#run(work).finally(() => {
      this.repositories.inviters.hold(null);
    });
  }

  openInviteSignUpScope(userId: UserId): void {
    this.#inviteSignUpScope = userId;
  }

  closeInviteSignUpScope(): void {
    this.#inviteSignUpScope = null;
  }

  withinInviteSignUp<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: IInviteTokenRepositories) => Promise<T>,
  ): Promise<T> {
    this.inviteSignUpsSeen.push([userId, tokenHash]);
    if (this.#inviteSignUpScope === null) {
      return Promise.reject(SharedErrors.noOpenTransactionScope());
    }
    if (!this.#inviteSignUpScope.equals(userId)) {
      return Promise.reject(WorkspacesErrors.inviteSignUpOutsideTransaction());
    }
    return this.#run(async (repositories) => {
      const result = await work(repositories);
      const invite = await repositories.invites.findByHash(tokenHash);
      if (invite?.acceptedBy?.equals(userId) !== true) {
        throw WorkspacesErrors.inviteSignUpNotRedeemed();
      }
      return result;
    });
  }

  async #run<T>(
    work: (
      repositories: INewWorkspaceRepositories &
        IWorkspaceRepositories &
        IInviteTokenRepositories &
        IInviteTokenHolderRepositories &
        IUserRepositories,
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
