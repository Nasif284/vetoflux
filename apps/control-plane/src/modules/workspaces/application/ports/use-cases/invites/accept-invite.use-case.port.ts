import type { RoleName } from "../../../../domain/value-objects/role.value-object.ts";
import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface AcceptInviteInput {
  /** The signed-in caller; not yet a member of the workspace. */
  userId: UserId;
  /** The secret from the invite link. Never stored or logged. */
  token: string;
  ip: string | null;
}

export interface AcceptInviteResult {
  /** The database UUID, without `ws_`. */
  workspaceId: string;
  /** The caller's role in the workspace now: the invite's, or the one they already had (Q9). */
  role: RoleName;
}

export interface AcceptInvite {
  execute(input: AcceptInviteInput): Promise<AcceptInviteResult>;
}

export const ACCEPT_INVITE = Symbol("AcceptInvite");
