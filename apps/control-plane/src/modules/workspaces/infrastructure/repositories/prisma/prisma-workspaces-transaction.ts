import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  setInviteTokenHash,
  type TransactionClient,
  withInviteToken,
  withUser,
  withWorkspace,
} from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { PrismaTransactionScope } from "../../../../../shared/infrastructure/prisma/transaction-scope.ts";
import type {
  InviteTokenHolderRepositories,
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
import { PrismaInviterRepository } from "../prisma-inviter.repository.ts";
import { PrismaMemberProfileRepository } from "../prisma-member-profile.repository.ts";
import { PrismaMembershipRepository } from "../prisma-membership.repository.ts";
import { PrismaMyInviteRepository } from "../prisma-my-invite.repository.ts";
import { PrismaWorkspaceRepository } from "../prisma-workspace.repository.ts";

export interface WorkspacesTransactionSettings {
  emailPayloadKey: Uint8Array;
  newId: () => string;
}

export class PrismaWorkspacesTransaction implements WorkspacesTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: WorkspacesTransactionSettings;
  readonly #scope: PrismaTransactionScope;

  constructor(
    prisma: PrismaClient,
    settings: WorkspacesTransactionSettings,
    scope: PrismaTransactionScope,
  ) {
    this.#prisma = prisma;
    this.#settings = settings;
    this.#scope = scope;
  }

  asUser<T>(userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T> {
    return withUser(this.#prisma, userId.value, (tx) =>
      work({
        memberships: new PrismaMembershipRepository(tx),
        myInvites: new PrismaMyInviteRepository(tx),
      }),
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
      return work(this.#inviteTokenRepositories(tx));
    });
  }

  asInviteTokenHolder<T>(
    tokenHash: TokenHash,
    work: (repositories: InviteTokenHolderRepositories) => Promise<T>,
  ): Promise<T> {
    return withInviteToken(this.#prisma, tokenHash.toBytes(), (tx) =>
      work({
        invites: new PrismaInviteRepository(tx),
        workspaces: new PrismaWorkspaceRepository(tx),
        inviters: new PrismaInviterRepository(tx),
      }),
    );
  }

  // Security: joins the account's open transaction (never opens one) and refuses to return unless
  // the invite is accepted by that user, so the account can commit only with a redeemed invite.
  withinInviteSignUp<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: InviteTokenRepositories) => Promise<T>,
  ): Promise<T> {
    return this.#scope.join(async (tx) => {
      const context = await tx.$queryRaw<{ userId: string | null }[]>`
        SELECT NULLIF(current_setting('app.user_id', true), '') AS "userId"`;
      if (context[0]?.userId !== userId.value) {
        throw WorkspacesErrors.inviteSignUpOutsideTransaction();
      }
      await setInviteTokenHash(tx, tokenHash.toBytes());
      const result = await work(this.#inviteTokenRepositories(tx));
      const redeemed = await tx.$queryRaw<{ found: boolean }[]>`
        SELECT EXISTS (
          SELECT 1 FROM invites
          WHERE token_hash = ${tokenHash.toBytes()}::bytea AND accepted_by = ${userId.value}::uuid
        ) AS found`;
      if (redeemed[0]?.found !== true) {
        throw WorkspacesErrors.inviteSignUpNotRedeemed();
      }
      this.#scope.confirm();
      return result;
    });
  }

  #inviteTokenRepositories(tx: TransactionClient): InviteTokenRepositories {
    return {
      invites: new PrismaInviteRepository(tx),
      workspaces: new PrismaWorkspaceRepository(tx),
      memberships: new PrismaMembershipRepository(tx),
      configChanges: this.#configChanges(tx),
    };
  }

  #configChanges(tx: TransactionClient): PrismaConfigChangeOutboxRepository {
    return new PrismaConfigChangeOutboxRepository(tx, { newId: this.#settings.newId });
  }

  #idempotencyKeys(tx: TransactionClient): PrismaIdempotencyKeyRepository {
    return new PrismaIdempotencyKeyRepository(tx, { newId: this.#settings.newId });
  }
}
