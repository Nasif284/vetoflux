import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface InvitedAccountRequest<T> {
  email: EmailAddress;
  displayName: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
  /** Runs in the account's own transaction; a throw leaves no account. */
  joinWorkspace: (userId: UserId) => Promise<T>;
}

export interface InvitedAccountUser {
  userId: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date;
}

export interface InvitedAccountSession {
  refreshToken: { value: string; expiresAt: Date };
  accessToken: { token: string; expiresAt: Date };
}

export interface InvitedAccount<T> {
  user: InvitedAccountUser;
  session: InvitedAccountSession;
  joined: T;
}

/** Creates a verified account and its session, committed only together with `joinWorkspace`. */
export interface InvitedAccounts {
  register<T>(request: InvitedAccountRequest<T>): Promise<InvitedAccount<T>>;
}
