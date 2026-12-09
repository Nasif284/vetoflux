import type { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";

export interface VerificationEmail {
  toEmail: EmailAddress;
  /** Holds the secret token. The adapter encrypts the payload before storing it (Q15). */
  verifyUrl: string;
}

export interface SignupEmail {
  toEmail: EmailAddress;
  /** Holds the secret token in the fragment. The adapter encrypts the payload before storing it. */
  signupUrl: string;
}

export interface ExistingAccountEmail {
  toEmail: EmailAddress;
  /** The sign-in page; no token. */
  loginUrl: string;
}

export interface EmailOutboxRepository {
  /** Adds an `email_verify` row to the outbox in the caller's transaction; a worker sends it later. */
  enqueueVerificationEmail(email: VerificationEmail): Promise<void>;

  /** Adds a row with the "finish creating your account" link, in the caller's transaction. */
  enqueueSignupEmail(email: SignupEmail): Promise<void>;

  /** Adds a row telling the owner that the email already has an account, in the caller's transaction. */
  enqueueExistingAccountEmail(email: ExistingAccountEmail): Promise<void>;
}
