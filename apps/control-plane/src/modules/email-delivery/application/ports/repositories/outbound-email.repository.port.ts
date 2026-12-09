import type { OutboundEmail } from "../../../domain/entities/outbound-email.entity.ts";
import type { EmailPayload } from "../../../domain/value-objects/email-payload.value-object.ts";

/** A queued email claimed for sending, with its decrypted payload. */
export interface ClaimedEmail {
  email: OutboundEmail;
  /** Null when the stored payload cannot be decrypted or read; such a row is never sent. */
  payload: EmailPayload | null;
}

export interface OutboundEmailRepository {
  /**
   * The oldest queued email whose `nextAttemptAt` is at or before `now`, locked until the
   * transaction ends, or null when none is due. Rows another worker holds are skipped
   * (`SKIP LOCKED`), so two workers never claim the same email.
   */
  claimNextDue(now: Date): Promise<ClaimedEmail | null>;

  /**
   * Saves the status, attempts, last error, provider message id, sent time and next attempt
   * time. Security: once the email is no longer queued, its payload is cleared, so a sent or
   * failed row no longer holds the link.
   */
  save(email: OutboundEmail): Promise<void>;
}
