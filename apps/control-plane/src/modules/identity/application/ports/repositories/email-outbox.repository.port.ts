import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";

export interface SignupEmail {
  toEmail: EmailAddress;
  signupUrl: string;
  linkExpiresAt: Date;
}

export interface ExistingAccountEmail {
  toEmail: EmailAddress;
  loginUrl: string;
  linkExpiresAt: Date;
}

export interface PasswordResetEmail {
  toEmail: EmailAddress;
  resetUrl: string;
  linkExpiresAt: Date;
}

export interface EmailOutboxRepository {
  enqueueSignupEmail(email: SignupEmail): Promise<void>;

  enqueueExistingAccountEmail(email: ExistingAccountEmail): Promise<void>;

  enqueuePasswordResetEmail(email: PasswordResetEmail): Promise<void>;
}
