import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IWorkspaceRepository {
  add(workspace: Workspace): Promise<void>;

  findById(id: WorkspaceId): Promise<Workspace | null>;

  lockById(id: WorkspaceId): Promise<Workspace | null>;

  countCreatedBy(userId: UserId): Promise<number>;
}
