import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";

export interface WorkspaceRepository {
  /**
   * Inserts a new workspace. Fails with `VF_CONFLICT` when the slug is taken: the unique index
   * sees every workspace, even those row-level security hides from this caller.
   */
  add(workspace: Workspace): Promise<void>;

  /** How many workspaces this user has created (for the per-user cap, spec Q11). */
  countCreatedBy(userId: UserId): Promise<number>;
}
