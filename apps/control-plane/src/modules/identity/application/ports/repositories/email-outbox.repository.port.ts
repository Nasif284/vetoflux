import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";

export interface ISignupEmail {
  toEmail: EmailAddress;
  signupUrl: string;
  linkExpiresAt: Date;
}

export interface IExistingAccountEmail {
  toEmail: EmailAddress;
  loginUrl: string;
  linkExpiresAt: Date;
}

export interface IPasswordResetEmail {
  toEmail: EmailAddress;
  resetUrl: string;
  linkExpiresAt: Date;
}

export interface IEmailOutboxRepository {
  enqueueSignupEmail(email: ISignupEmail): Promise<void>;

  enqueueExistingAccountEmail(email: IExistingAccountEmail): Promise<void>;

  enqueuePasswordResetEmail(email: IPasswordResetEmail): Promise<void>;
}
