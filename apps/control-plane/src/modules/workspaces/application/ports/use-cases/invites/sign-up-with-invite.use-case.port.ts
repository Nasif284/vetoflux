import { type RoleName } from "../../../../domain/enums/role.enum.ts";
import type {
  InvitedAccountSession,
  InvitedAccountUser,
} from "../../services/invited-accounts.port.ts";

export interface SignUpWithInviteInput {
  token: string;
  password: string;
  displayName: string;
  ip: string | null;
  userAgent: string | null;
}

export interface SignUpWithInviteResult {
  user: InvitedAccountUser;
  session: InvitedAccountSession;
  workspaceId: string;
  role: RoleName;
}

export interface SignUpWithInvite {
  execute(input: SignUpWithInviteInput): Promise<SignUpWithInviteResult>;
}

export const SIGN_UP_WITH_INVITE = Symbol("SignUpWithInvite");
