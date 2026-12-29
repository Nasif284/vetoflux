import { type RoleName } from "../../../../domain/enums/role.enum.ts";
import type {
  IInvitedAccountSession,
  IInvitedAccountUser,
} from "../../services/invited-accounts.port.ts";

export interface ISignUpWithInviteInput {
  token: string;
  password: string;
  displayName: string;
  ip: string | null;
  userAgent: string | null;
}

export interface ISignUpWithInviteResult {
  user: IInvitedAccountUser;
  session: IInvitedAccountSession;
  workspaceId: string;
  role: RoleName;
}

export interface ISignUpWithInvite {
  execute(input: ISignUpWithInviteInput): Promise<ISignUpWithInviteResult>;
}

export const SIGN_UP_WITH_INVITE = Symbol("SignUpWithInvite");
