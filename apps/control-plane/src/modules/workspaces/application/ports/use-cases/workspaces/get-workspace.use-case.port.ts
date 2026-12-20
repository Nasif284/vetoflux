import type { Role } from "../../../../domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Workspace } from "../../../../domain/entities/workspace.entity.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface GetWorkspaceInput {
  workspaceId: WorkspaceId;
  userId: UserId;
}

export interface GetWorkspaceResult {
  workspace: Workspace;
  role: Role;
}

export interface GetWorkspace {
  execute(input: GetWorkspaceInput): Promise<GetWorkspaceResult>;
}

export const GET_WORKSPACE = Symbol("GetWorkspace");
