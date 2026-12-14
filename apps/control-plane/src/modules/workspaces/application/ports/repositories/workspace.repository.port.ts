import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface WorkspaceRepository {
  /** Inserts a workspace; VF_CONFLICT when the slug is taken, even by a hidden workspace. */
  add(workspace: Workspace): Promise<void>;

  /** The workspace, or null when it does not exist (or row-level security hides it). */
  findById(id: WorkspaceId): Promise<Workspace | null>;

  /** Loads and locks the workspace FOR UPDATE, so membership changes run one at a time; or null. */
  lockById(id: WorkspaceId): Promise<Workspace | null>;

  /** Workspaces this user created, left ones included (cap, Q11); holds a per-user lock. */
  countCreatedBy(userId: UserId): Promise<number>;
}
