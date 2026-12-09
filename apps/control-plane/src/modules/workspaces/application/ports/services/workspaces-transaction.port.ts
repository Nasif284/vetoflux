import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { ConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IdempotencyKeyRepository } from "../repositories/idempotency-key.repository.port.ts";
import type { MembershipRepository } from "../repositories/membership.repository.port.ts";
import type { WorkspaceRepository } from "../repositories/workspace.repository.port.ts";

/** The repositories for creating one workspace, bound to one open transaction. */
export interface NewWorkspaceRepositories {
  workspaces: WorkspaceRepository;
  memberships: MembershipRepository;
  configChanges: ConfigChangeOutboxRepository;
  idempotencyKeys: IdempotencyKeyRepository;
}

export interface WorkspacesTransaction {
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
