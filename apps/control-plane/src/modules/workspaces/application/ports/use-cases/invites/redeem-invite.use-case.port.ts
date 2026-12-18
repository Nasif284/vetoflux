import type { EmailAddress } from "../../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Invite } from "../../../../domain/entities/invite.entity.ts";
import { type RoleName } from "../../../../domain/enums/role.enum.ts";
import type { InviteTokenRepositories } from "../../services/workspaces-transaction.port.ts";

/** The caller has locked the invite and checked its workspace is active, in its transaction. */
export interface RedeemInviteInput {
  invite: Invite;
  userId: UserId;
  userEmail: EmailAddress;
  ip: string | null;
  now: Date;
  repositories: InviteTokenRepositories;
}

export interface RedeemInviteResult {
  workspaceId: string;
  role: RoleName;
}

export interface RedeemInvite {
  execute(input: RedeemInviteInput): Promise<RedeemInviteResult>;
}

export const REDEEM_INVITE = Symbol("RedeemInvite");
