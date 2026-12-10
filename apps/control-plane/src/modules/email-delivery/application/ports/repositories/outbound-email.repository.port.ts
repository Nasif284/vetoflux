import type { OutboundEmail } from "../../../domain/entities/outbound-email.entity.ts";
import type { EmailPayload } from "../../../domain/value-objects/email-payload.value-object.ts";

/**
 * Why a claimed email's payload cannot be sent:
 * - `unreadable`: it does not decrypt, or its fields are missing or invalid. Never sent.
 * - `link_off_origin`: it decrypts, but the link is not on the worker's DASHBOARD_ORIGIN. That
 *   points at the worker's config, not at the row, so the row is kept for a later attempt.
 */
export type PayloadProblem = "unreadable" | "link_off_origin";

/** A queued email claimed for sending, with its decrypted payload. */
export interface ClaimedEmail {
  kind: "email";
  email: OutboundEmail;
  payload: EmailPayload | PayloadProblem;
}

/**
 * A queued row claimed but not loadable as an OutboundEmail (it breaks a domain rule, such as
 * an address the current rules refuse). Only its id, so nothing from the row can leak.
 */
export interface InvalidEmailRow {
  kind: "invalid_row";
  id: string;
}

export interface OutboundEmailRepository {
  /**
   * The oldest queued email whose `nextAttemptAt` is at or before `now`, locked until the
   * transaction ends, or null when none is due. Rows another worker holds are skipped
   * (`SKIP LOCKED`), so two workers never claim the same email.
   */
  claimNextDue(now: Date): Promise<ClaimedEmail | InvalidEmailRow | null>;

  /**
   * Marks a claimed invalid row failed (`row_invalid`) and clears its payload, so it is never
   * claimed again and does not block the emails behind it.
   */
  markRowInvalid(id: string): Promise<void>;

  /**
   * Saves the status, attempts, last error, provider message id, sent time and next attempt
   * time. Security: once the email is no longer queued, its payload is cleared, so a sent or
   * failed row no longer holds the link.
   */
  save(email: OutboundEmail): Promise<void>;
}
