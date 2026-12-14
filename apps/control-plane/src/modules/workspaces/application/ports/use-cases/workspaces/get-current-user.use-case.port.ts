import type { MyWorkspace } from "../../repositories/membership.repository.port.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { UserProfile } from "../../services/user-directory.port.ts";

export interface GetCurrentUserInput {
  userId: UserId;
}

export interface GetCurrentUserResult {
  user: UserProfile;
  /** Every active workspace the user belongs to, with the user's role, by workspace id. */
  workspaces: MyWorkspace[];
}

export interface GetCurrentUser {
  execute(input: GetCurrentUserInput): Promise<GetCurrentUserResult>;
}

export const GET_CURRENT_USER = Symbol("GetCurrentUser");
