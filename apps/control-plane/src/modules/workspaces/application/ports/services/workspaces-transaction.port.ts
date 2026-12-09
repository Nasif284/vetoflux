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
  /**
   * Runs `work` in one database transaction with only `app.user_id` set, so row-level security
   * shows the user's own memberships and the workspaces they belong to (lists and `/me`).
   */
  asUser<T>(userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T>;

  /**
   * Runs `work` in one database transaction with `app.user_id` and `app.workspace_id` set. Used
   * by every `{ws}` route, after the guard has checked the caller's role.
   */
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: WorkspaceRepositories) => Promise<T>,
  ): Promise<T>;

  /**
   * Runs `work` in one database transaction with `app.user_id` set to `userId` and
   * `app.workspace_id` set to the workspace being created. Commits when `work` resolves; rolls
   * back and rethrows when it rejects.
   */
  asNewWorkspace<T>(
    workspaceId: WorkspaceId,
    userId: UserId,
    work: (repositories: NewWorkspaceRepositories) => Promise<T>,
  ): Promise<T>;
}
