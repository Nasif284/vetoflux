import type { IInviterRepository } from "../repositories/inviter.repository.port.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IIdempotencyKeyRepository } from "../repositories/idempotency-key.repository.port.ts";
import type { IInviteEmailOutboxRepository } from "../repositories/invite-email-outbox.repository.port.ts";
import type { IInviteRepository } from "../repositories/invite.repository.port.ts";
import type { IMemberProfileRepository } from "../repositories/member-profile.repository.port.ts";
import type { IMyInviteRepository } from "../repositories/my-invite.repository.port.ts";
import type { IMembershipRepository } from "../repositories/membership.repository.port.ts";
import type { IWorkspaceRepository } from "../repositories/workspace.repository.port.ts";

export interface INewWorkspaceRepositories {
  workspaces: IWorkspaceRepository;
  memberships: IMembershipRepository;
  configChanges: IConfigChangeOutboxRepository;
  idempotencyKeys: IIdempotencyKeyRepository;
}

export interface IUserRepositories {
  memberships: IMembershipRepository;
  myInvites: IMyInviteRepository;
}

export interface IInviteTokenRepositories {
  invites: IInviteRepository;
  workspaces: IWorkspaceRepository;
  memberships: IMembershipRepository;
  configChanges: IConfigChangeOutboxRepository;
}

export interface IInviteTokenHolderRepositories {
  invites: IInviteRepository;
  workspaces: IWorkspaceRepository;
  inviters: IInviterRepository;
}

export interface IWorkspaceRepositories {
  workspaces: IWorkspaceRepository;
  memberships: IMembershipRepository;
  memberProfiles: IMemberProfileRepository;
  invites: IInviteRepository;
  inviteEmails: IInviteEmailOutboxRepository;
  configChanges: IConfigChangeOutboxRepository;
  idempotencyKeys: IIdempotencyKeyRepository;
}

export interface IWorkspacesTransaction {
  asUser<T>(userId: UserId, work: (repositories: IUserRepositories) => Promise<T>): Promise<T>;

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IWorkspaceRepositories) => Promise<T>,
  ): Promise<T>;

  asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: INewWorkspaceRepositories) => Promise<T>,
  ): Promise<T>;

  asInviteToken<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: IInviteTokenRepositories) => Promise<T>,
  ): Promise<T>;

  asInviteTokenHolder<T>(
    tokenHash: TokenHash,
    work: (repositories: IInviteTokenHolderRepositories) => Promise<T>,
  ): Promise<T>;

  withinInviteSignUp<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: IInviteTokenRepositories) => Promise<T>,
  ): Promise<T>;
}
