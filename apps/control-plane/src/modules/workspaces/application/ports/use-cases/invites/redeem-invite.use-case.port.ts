import type { EmailAddress } from "../../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Invite } from "../../../../domain/entities/invite.entity.ts";
import { type RoleName } from "../../../../domain/enums/role.enum.ts";
import type { IInviteTokenRepositories } from "../../services/workspaces-transaction.port.ts";

export interface IRedeemInviteInput {
  invite: Invite;
  userId: UserId;
  userEmail: EmailAddress;
  ip: string | null;
  now: Date;
  repositories: IInviteTokenRepositories;
}

export interface IRedeemInviteResult {
  workspaceId: string;
  role: RoleName;
}

export interface IRedeemInvite {
  execute(input: IRedeemInviteInput): Promise<IRedeemInviteResult>;
}

export const REDEEM_INVITE = Symbol("RedeemInvite");
