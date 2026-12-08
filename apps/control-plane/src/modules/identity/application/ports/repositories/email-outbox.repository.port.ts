import type { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";

export interface VerificationEmail {
  toEmail: EmailAddress;
  /** Holds the secret token. The adapter encrypts the payload before storing it (Q15). */
  verifyUrl: string;
}

export interface EmailOutboxRepository {
  /** Adds an `email_verify` row to the outbox in the caller's transaction; a worker sends it later. */
  enqueueVerificationEmail(email: VerificationEmail): Promise<void>;
}
