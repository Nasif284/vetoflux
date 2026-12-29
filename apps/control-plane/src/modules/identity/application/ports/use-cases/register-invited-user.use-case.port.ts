import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IIssuedSession } from "./issue-session.use-case.port.ts";

export interface IRegisterInvitedUserInput<T> {
  email: string;
  displayName: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
  joinWorkspace: (userId: UserId) => Promise<T>;
}

export interface IRegisteredInvitedUser {
  userId: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date;
}

export interface IRegisterInvitedUserResult<T> {
  user: IRegisteredInvitedUser;
  session: IIssuedSession;
  joined: T;
}

/** Security: only for invite sign-up, whose caller proved the mailbox with an invite token. */
export interface IRegisterInvitedUser {
  execute<T>(input: IRegisterInvitedUserInput<T>): Promise<IRegisterInvitedUserResult<T>>;
}

export const REGISTER_INVITED_USER = Symbol("RegisterInvitedUser");
