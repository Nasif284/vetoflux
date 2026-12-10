import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";

export interface SignupEmail {
  toEmail: EmailAddress;
  /** Holds the secret token in the fragment. The adapter encrypts the payload before storing it. */
  signupUrl: string;
  /** When the link stops working; the worker never sends a dead link (spec s4-workspaces Q20). */
  linkExpiresAt: Date;
}

export interface ExistingAccountEmail {
  toEmail: EmailAddress;
  /** The sign-in page; no token. */
  loginUrl: string;
  /** The sign-up request's expiry, so both emails look and age the same (Q20). */
  linkExpiresAt: Date;
}

export interface EmailOutboxRepository {
  /** Adds a row with the "finish creating your account" link, in the caller's transaction. */
  enqueueSignupEmail(email: SignupEmail): Promise<void>;

  /** Adds a row telling the owner that the email already has an account, in the caller's transaction. */
  enqueueExistingAccountEmail(email: ExistingAccountEmail): Promise<void>;
}
