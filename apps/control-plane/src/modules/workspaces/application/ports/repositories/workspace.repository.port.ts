import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface WorkspaceRepository {
  /**
   * Inserts a new workspace. Fails with `VF_CONFLICT` when the slug is taken: the unique index
   * sees every workspace, even those row-level security hides from this caller.
   */
  add(workspace: Workspace): Promise<void>;

  /** The workspace, or null when it does not exist (or row-level security hides it). */
  findById(id: WorkspaceId): Promise<Workspace | null>;

  /**
   * Loads the workspace and locks its row (`FOR UPDATE`) until the transaction ends, or null when
   * it does not exist. Every membership change takes this lock first, so two changes in one
   * workspace run one after the other and cannot both pass the last-owner check.
   */
  lockById(id: WorkspaceId): Promise<Workspace | null>;

  /**
   * How many workspaces this user has created, including ones they have since left (for the
   * per-user cap, spec Q11). Holds a per-user lock until the transaction ends, so two parallel
   * creates by one user count one after the other.
   */
  countCreatedBy(userId: UserId): Promise<number>;
}
