import type { InviterRepository } from "../repositories/inviter.repository.port.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IdempotencyKeyRepository } from "../repositories/idempotency-key.repository.port.ts";
import type { InviteEmailOutboxRepository } from "../repositories/invite-email-outbox.repository.port.ts";
import type { InviteRepository } from "../repositories/invite.repository.port.ts";
import type { MemberProfileRepository } from "../repositories/member-profile.repository.port.ts";
import type { MyInviteRepository } from "../repositories/my-invite.repository.port.ts";
import type { MembershipRepository } from "../repositories/membership.repository.port.ts";
import type { WorkspaceRepository } from "../repositories/workspace.repository.port.ts";

export interface NewWorkspaceRepositories {
  workspaces: WorkspaceRepository;
  memberships: MembershipRepository;
  configChanges: ConfigChangeOutboxRepository;
  idempotencyKeys: IdempotencyKeyRepository;
}

export interface UserRepositories {
  memberships: MembershipRepository;
  myInvites: MyInviteRepository;
}

export interface InviteTokenRepositories {
  invites: InviteRepository;
  workspaces: WorkspaceRepository;
  memberships: MembershipRepository;
  configChanges: ConfigChangeOutboxRepository;
}

export interface InviteTokenHolderRepositories {
  invites: InviteRepository;
  workspaces: WorkspaceRepository;
  inviters: InviterRepository;
}

export interface WorkspaceRepositories {
  workspaces: WorkspaceRepository;
  memberships: MembershipRepository;
  memberProfiles: MemberProfileRepository;
  invites: InviteRepository;
  inviteEmails: InviteEmailOutboxRepository;
  configChanges: ConfigChangeOutboxRepository;
  idempotencyKeys: IdempotencyKeyRepository;
}

export interface WorkspacesTransaction {
  asUser<T>(userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T>;

  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: WorkspaceRepositories) => Promise<T>,
  ): Promise<T>;

  asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: NewWorkspaceRepositories) => Promise<T>,
  ): Promise<T>;

  asInviteToken<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: InviteTokenRepositories) => Promise<T>,
  ): Promise<T>;

  /** Only the token holder's view (`app.invite_token_hash`): no user, no workspace context. */
  asInviteTokenHolder<T>(
    tokenHash: TokenHash,
    work: (repositories: InviteTokenHolderRepositories) => Promise<T>,
  ): Promise<T>;

  /** Joins the open invited-account transaction; refuses without one or if not redeemed. */
  withinInviteSignUp<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: InviteTokenRepositories) => Promise<T>,
  ): Promise<T>;
}
