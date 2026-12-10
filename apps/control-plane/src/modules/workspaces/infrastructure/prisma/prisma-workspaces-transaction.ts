import type { PrismaClient } from "../../../../generated/prisma/client.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  setInviteTokenHash,
  type TransactionClient,
  withUser,
  withWorkspace,
} from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  InviteTokenRepositories,
  NewWorkspaceRepositories,
  UserRepositories,
  WorkspaceRepositories,
  WorkspacesTransaction,
} from "../../application/ports/services/workspaces-transaction.port.ts";
import type { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { PrismaConfigChangeOutboxRepository } from "./repositories/prisma-config-change-outbox.repository.ts";
import { PrismaIdempotencyKeyRepository } from "./repositories/prisma-idempotency-key.repository.ts";
import { PrismaInviteEmailOutboxRepository } from "./repositories/prisma-invite-email-outbox.repository.ts";
import { PrismaInviteRepository } from "./repositories/prisma-invite.repository.ts";
import { PrismaMemberProfileRepository } from "./repositories/prisma-member-profile.repository.ts";
import { PrismaMembershipRepository } from "./repositories/prisma-membership.repository.ts";
import { PrismaWorkspaceRepository } from "./repositories/prisma-workspace.repository.ts";

export interface WorkspacesTransactionSettings {
  /** AES-256-GCM key for the email outbox payload (32 bytes). */
  emailPayloadKey: Uint8Array;
  /** Makes outbox and idempotency-key row ids (UUIDv7). */
  newId: () => string;
}

/**
 * One database transaction per call. Each mode sets only the settings it needs (`app.user_id`,
 * `app.workspace_id`, `app.invite_token_hash`), so row-level security limits the repositories to
 * those rows. Commits when `work` resolves, rolls back and rethrows when it rejects.
 */
export class PrismaWorkspacesTransaction implements WorkspacesTransaction {
  readonly #prisma: PrismaClient;
  readonly #settings: WorkspacesTransactionSettings;

  constructor(prisma: PrismaClient, settings: WorkspacesTransactionSettings) {
    this.#prisma = prisma;
    this.#settings = settings;
  }

  asUser<T>(userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T> {
    return withUser(this.#prisma, userId.value, (tx) =>
      work({ memberships: new PrismaMembershipRepository(tx) }),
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

  // Security: app.workspace_id is the id of the workspace being created, so the insert policies
  // (workspace_creation, owner_at_creation) allow only that workspace and its creator as owner.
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

  // Security: no app.workspace_id, because the caller is not a member yet; row-level security
  // shows only the invite with this token hash and its workspace (spec Q8).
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
}
