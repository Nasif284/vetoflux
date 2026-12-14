import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { ConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IdempotencyKeyRepository } from "../repositories/idempotency-key.repository.port.ts";
import type { InviteEmailOutboxRepository } from "../repositories/invite-email-outbox.repository.port.ts";
import type { InviteRepository } from "../repositories/invite.repository.port.ts";
import type { MemberProfileRepository } from "../repositories/member-profile.repository.port.ts";
import type { MembershipRepository } from "../repositories/membership.repository.port.ts";
import type { WorkspaceRepository } from "../repositories/workspace.repository.port.ts";

/** The repositories for creating one workspace, bound to one open transaction. */
export interface NewWorkspaceRepositories {
  workspaces: WorkspaceRepository;
  memberships: MembershipRepository;
  configChanges: ConfigChangeOutboxRepository;
  idempotencyKeys: IdempotencyKeyRepository;
}

/** The repositories for reading the caller's own data, bound to one open transaction. */
export interface UserRepositories {
  memberships: MembershipRepository;
}

/** The repositories for accepting one invite, bound to one open transaction. */
export interface InviteTokenRepositories {
  invites: InviteRepository;
  workspaces: WorkspaceRepository;
  memberships: MembershipRepository;
  configChanges: ConfigChangeOutboxRepository;
}

/** The repositories for one workspace route, bound to one open transaction. */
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
  /** Runs `work` with only `app.user_id` set: the user's memberships and workspaces. */
  asUser<T>(userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T>;

  /** Runs `work` with `app.user_id` and `app.workspace_id` set, for every `{ws}` route. */
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: WorkspaceRepositories) => Promise<T>,
  ): Promise<T>;

  /** Runs `work` as `userId` with `app.workspace_id` set to the workspace being created. */
  asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: NewWorkspaceRepositories) => Promise<T>,
  ): Promise<T>;

  /** Runs `work` with `app.invite_token_hash` set, so RLS shows only that invite (spec Q8). */
  asInviteToken<T>(
    userId: UserId,
    tokenHash: TokenHash,
    work: (repositories: InviteTokenRepositories) => Promise<T>,
  ): Promise<T>;
}
