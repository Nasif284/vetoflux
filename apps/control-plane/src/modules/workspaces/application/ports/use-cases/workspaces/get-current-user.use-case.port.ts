import type { IMyWorkspace } from "../../repositories/membership.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { ICurrentUserProfile } from "../../services/user-directory.port.ts";

export interface IGetCurrentUserInput {
  userId: UserId;
}

export interface IGetCurrentUserResult {
  user: ICurrentUserProfile;
  workspaces: IMyWorkspace[];
}

export interface IGetCurrentUser {
  execute(input: IGetCurrentUserInput): Promise<IGetCurrentUserResult>;
}

export const GET_CURRENT_USER = Symbol("GetCurrentUser");
