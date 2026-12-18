import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type RoleName } from "../../../../domain/enums/role.enum.ts";

export interface AcceptMyInviteInput {
  userId: UserId;
  /** The invite's UUID, unchecked; a malformed one answers like an unknown one. */
  inviteId: string;
  ip: string | null;
}

export interface AcceptMyInviteResult {
  workspaceId: string;
  role: RoleName;
}

export interface AcceptMyInvite {
  execute(input: AcceptMyInviteInput): Promise<AcceptMyInviteResult>;
}

export const ACCEPT_MY_INVITE = Symbol("AcceptMyInvite");
