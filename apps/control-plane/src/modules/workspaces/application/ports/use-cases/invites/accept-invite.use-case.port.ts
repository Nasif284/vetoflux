import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type RoleName } from "../../../../domain/enums/role.enum.ts";

export interface AcceptInviteInput {
  userId: UserId;
  token: string;
  ip: string | null;
}

export interface AcceptInviteResult {
  workspaceId: string;
  role: RoleName;
}

export interface AcceptInvite {
  execute(input: AcceptInviteInput): Promise<AcceptInviteResult>;
}

export const ACCEPT_INVITE = Symbol("AcceptInvite");
