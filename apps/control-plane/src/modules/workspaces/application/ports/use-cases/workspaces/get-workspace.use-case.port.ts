import type { Role } from "../../../../domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Workspace } from "../../../../domain/entities/workspace.entity.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";

export interface IGetWorkspaceInput {
  workspaceId: WorkspaceId;
  userId: UserId;
}

export interface IGetWorkspaceResult {
  workspace: Workspace;
  role: Role;
}

export interface IGetWorkspace {
  execute(input: IGetWorkspaceInput): Promise<IGetWorkspaceResult>;
}

export const GET_WORKSPACE = Symbol("GetWorkspace");
