import type { OutboundEmail } from "../../../domain/entities/outbound-email.entity.ts";
import type { EmailPayload } from "../../../domain/value-objects/email-payload.value-object.ts";

/** `unreadable`: never sent. `link_off_origin`: worker config is wrong, so the row is kept. */
export type PayloadProblem = "unreadable" | "link_off_origin";

/** A queued email claimed for sending, with its decrypted payload. */
export interface ClaimedEmail {
  kind: "email";
  email: OutboundEmail;
  payload: EmailPayload | PayloadProblem;
}

/** A claimed row that breaks a domain rule; only its id, so nothing from the row can leak. */
export interface InvalidEmailRow {
  kind: "invalid_row";
  id: string;
}

export interface OutboundEmailRepository {
  /** Oldest due queued email, locked with SKIP LOCKED so two workers never claim it; or null. */
  claimNextDue(now: Date): Promise<ClaimedEmail | InvalidEmailRow | null>;

  /** Marks an invalid claimed row failed and clears its payload, so it never blocks the queue. */
  markRowInvalid(id: string): Promise<void>;

  /** Saves the send outcome. Security: once not queued, the payload (the link) is cleared. */
  save(email: OutboundEmail): Promise<void>;
}
