import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IInvitedAccountRequest<T> {
  email: EmailAddress;
  displayName: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
  joinWorkspace: (userId: UserId) => Promise<T>;
}

export interface IInvitedAccountUser {
  userId: string;
  email: string;
  displayName: string;
  emailVerifiedAt: Date;
}

export interface IInvitedAccountSession {
  refreshToken: { value: string; expiresAt: Date };
  accessToken: { token: string; expiresAt: Date };
}

export interface IInvitedAccount<T> {
  user: IInvitedAccountUser;
  session: IInvitedAccountSession;
  joined: T;
}

export interface IInvitedAccounts {
  register<T>(request: IInvitedAccountRequest<T>): Promise<IInvitedAccount<T>>;
}
