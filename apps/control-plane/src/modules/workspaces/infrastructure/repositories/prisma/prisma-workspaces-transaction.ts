import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import type { MyInviteRepository } from "../../../application/ports/repositories/my-invite.repository.port.ts";
import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  setInviteTokenHash,
  type TransactionClient,
  withUser,
  withWorkspace,
} from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  InviteTokenRepositories,
  NewWorkspaceRepositories,
  UserRepositories,
  WorkspaceRepositories,
  WorkspacesTransaction,
} from "../../../application/ports/services/workspaces-transaction.port.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { PrismaConfigChangeOutboxRepository } from "../prisma-config-change-outbox.repository.ts";
import { PrismaIdempotencyKeyRepository } from "../prisma-idempotency-key.repository.ts";
import { PrismaInviteEmailOutboxRepository } from "../prisma-invite-email-outbox.repository.ts";
import { PrismaInviteRepository } from "../prisma-invite.repository.ts";
import { PrismaMemberProfileRepository } from "../prisma-member-profile.repository.ts";
import { PrismaMembershipRepository } from "../prisma-membership.repository.ts";
import { PrismaWorkspaceRepository } from "../prisma-workspace.repository.ts";

export interface WorkspacesTransactionSettings {
  emailPayloadKey: Uint8Array;
  newId: () => string;
}

// TODO(docs/specs/s4-invite-onboarding.md §3.5): PrismaMyInviteRepository over the new functions.
const MY_INVITES_NOT_READY: MyInviteRepository = {
  list: () => Promise.reject(new Error("My invites are not stored yet.")),
  tokenHashFor: () => Promise.reject(new Error("My invites are not stored yet.")),
};

export class PrismaWorkspacesTransaction implements WorkspacesTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: WorkspacesTransactionSettings;

  constructor(prisma: PrismaClient, settings: WorkspacesTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asUser<T>(userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T> {
    return withUser(this.#prisma, userId.value, (tx) =>
      work({ memberships: new PrismaMembershipRepository(tx), myInvites: MY_INVITES_NOT_READY }),
    );
  }

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: WorkspaceRepositories) => Promise<T>,
  ): Promise<T> {
    const context = { workspaceId: scope.workspaceId.value, userId: scope.userId.value };
    return withWorkspace(this.#prisma, context, (tx) =>
      work({
        workspaces: new PrismaWorkspaceRepository(tx),
        memberships: new PrismaMembershipRepository(tx),
        memberProfiles: new PrismaMemberProfileRepository(tx),
        invites: new PrismaInviteRepository(tx),
        inviteEmails: new PrismaInviteEmailOutboxRepository(tx, {
          payloadKey: this.#settings.emailPayloadKey,
          newId: this.#settings.newId,
        }),
        configChanges: this.#configChanges(tx),
        idempotencyKeys: this.#idempotencyKeys(tx),
      }),
    );
  }

  asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: NewWorkspaceRepositories) => Promise<T>,
  ): Promise<T> {
    const context = { workspaceId: workspaceId.value, userId: userId.value };
    return withWorkspace(this.#prisma, context, (tx) =>
      work({
        workspaces: new PrismaWorkspaceRepository(tx),
        memberships: new PrismaMembershipRepository(tx),
        configChanges: this.#configChanges(tx),
        idempotencyKeys: this.#idempotencyKeys(tx),
      }),
    );
  }

  asInviteToken<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: InviteTokenRepositories) => Promise<T>,
  ): Promise<T> {
    return withUser(this.#prisma, userId.value, async (tx) => {
      await setInviteTokenHash(tx, tokenHash.toBytes());
      return work({
        invites: new PrismaInviteRepository(tx),
        workspaces: new PrismaWorkspaceRepository(tx),
        memberships: new PrismaMembershipRepository(tx),
        configChanges: this.#configChanges(tx),
      });
    });
  }

  #configChanges(tx: TransactionClient): PrismaConfigChangeOutboxRepository {
    return new PrismaConfigChangeOutboxRepository(tx, { newId: this.#settings.newId });
  }

  #idempotencyKeys(tx: TransactionClient): PrismaIdempotencyKeyRepository {
    return new PrismaIdempotencyKeyRepository(tx, { newId: this.#settings.newId });
  }

  // TODO(docs/specs/s4-invite-onboarding.md §3.5): withInviteToken in rls-context.ts.
  asInviteTokenHolder: WorkspacesTransaction["asInviteTokenHolder"] = () =>
    Promise.reject(new Error("The invite token holder mode is not wired yet."));

  // TODO(docs/specs/s4-invite-onboarding.md §3.5): join the scope and check the redeemed invite.
  withinInviteSignUp: WorkspacesTransaction["withinInviteSignUp"] = () =>
    Promise.reject(WorkspacesErrors.inviteSignUpOutsideTransaction());
}
