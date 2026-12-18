import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IssuedSession } from "./issue-session.use-case.port.ts";

export interface RegisterInvitedUserInput<T> {
  email: string;
  displayName: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
  /** Runs inside the account's transaction, after the user is added; a throw rolls back both. */
  joinWorkspace: (userId: UserId) => Promise<T>;
}

export interface RegisteredInvitedUser {
  userId: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date;
}

export interface RegisterInvitedUserResult<T> {
  user: RegisteredInvitedUser;
  session: IssuedSession;
  joined: T;
}

/** Security: only for invite sign-up, whose caller proved the mailbox with an invite token. */
export interface RegisterInvitedUser {
  execute<T>(input: RegisterInvitedUserInput<T>): Promise<RegisterInvitedUserResult<T>>;
}

export const REGISTER_INVITED_USER = Symbol("RegisterInvitedUser");
