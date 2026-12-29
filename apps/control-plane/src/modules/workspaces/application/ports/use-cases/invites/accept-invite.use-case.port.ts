import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type RoleName } from "../../../../domain/enums/role.enum.ts";

export interface IAcceptInviteInput {
  userId: UserId;
  token: string;
  ip: string | null;
}

export interface IAcceptInviteResult {
  workspaceId: string;
  role: RoleName;
}

export interface IAcceptInvite {
  execute(input: IAcceptInviteInput): Promise<IAcceptInviteResult>;
}

export const ACCEPT_INVITE = Symbol("AcceptInvite");
