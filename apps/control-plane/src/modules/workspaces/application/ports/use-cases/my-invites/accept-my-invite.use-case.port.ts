import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type RoleName } from "../../../../domain/enums/role.enum.ts";

export interface IAcceptMyInviteInput {
  userId: UserId;
  inviteId: string;
  ip: string | null;
}

export interface IAcceptMyInviteResult {
  workspaceId: string;
  role: RoleName;
}

export interface IAcceptMyInvite {
  execute(input: IAcceptMyInviteInput): Promise<IAcceptMyInviteResult>;
}

export const ACCEPT_MY_INVITE = Symbol("AcceptMyInvite");
