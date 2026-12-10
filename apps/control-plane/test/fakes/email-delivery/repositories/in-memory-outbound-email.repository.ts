import type {
  ClaimedEmail,
  InvalidEmailRow,
  OutboundEmailRepository,
  PayloadProblem,
} from "../../../../src/modules/email-delivery/application/ports/repositories/outbound-email.repository.port.ts";
import { OutboundEmail } from "../../../../src/modules/email-delivery/domain/entities/outbound-email.entity.ts";
import type { EmailPayload } from "../../../../src/modules/email-delivery/domain/value-objects/email-payload.value-object.ts";

/**
 * One `email_outbox` row: the email and its payload. The payload is null once cleared; a
 * PayloadProblem stands in for a stored payload the worker cannot use.
 */
export interface StoredOutboundEmail {
  email: OutboundEmail;
  payload: EmailPayload | PayloadProblem | null;
}

/** A queued row the worker cannot load into an OutboundEmail (it breaks a domain rule). */
export interface StoredInvalidRow {
  nextAttemptAt: Date;
  status: "queued" | "failed";
}

// Rows are kept in insertion order, which stands in for `created_at`. Entries are replaced,
// never changed in place, so `snapshot`/`restore` can roll a transaction back.
export class InMemoryOutboundEmailRepository implements OutboundEmailRepository {
  rows = new Map<string, StoredOutboundEmail>();
  invalidRows = new Map<string, StoredInvalidRow>();
  #failure: Error | null = null;

  failWith(error: Error): void {
    this.#failure = error;
  }

  /** A null payload stands for one that cannot be decrypted or read ("unreadable"). */
  add(email: OutboundEmail, payload: EmailPayload | PayloadProblem | null): void {
    this.rows.set(email.id, { email: copyOf(email), payload: payload ?? "unreadable" });
  }

  addInvalidRow(id: string, nextAttemptAt: Date): void {
    this.invalidRows.set(id, { nextAttemptAt, status: "queued" });
  }

  snapshot(): { rows: Map<string, StoredOutboundEmail>; invalidRows: Map<string, StoredInvalidRow> } {
    return { rows: new Map(this.rows), invalidRows: new Map(this.invalidRows) };
  }

  restore(snapshot: {
    rows: Map<string, StoredOutboundEmail>;
    invalidRows: Map<string, StoredInvalidRow>;
  }): void {
    this.rows = new Map(snapshot.rows);
    this.invalidRows = new Map(snapshot.invalidRows);
  }

  claimNextDue(now: Date): Promise<ClaimedEmail | InvalidEmailRow | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    let next: { at: Date; claim: () => ClaimedEmail | InvalidEmailRow } | null = null;
    for (const row of this.rows.values()) {
      const at = row.email.nextAttemptAt;
      if (row.email.status === "queued" && at <= now && (next === null || at < next.at)) {
        const payload = row.payload ?? "unreadable";
        next = { at, claim: () => ({ kind: "email", email: copyOf(row.email), payload }) };
      }
    }
    for (const [id, row] of this.invalidRows) {
      const at = row.nextAttemptAt;
      if (row.status === "queued" && at <= now && (next === null || at < next.at)) {
        next = { at, claim: () => ({ kind: "invalid_row", id }) };
      }
    }
    return Promise.resolve(next === null ? null : next.claim());
  }

  markRowInvalid(id: string): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const row = this.invalidRows.get(id);
    if (row?.status !== "queued") {
      return Promise.reject(new Error(`No queued invalid row ${id}`));
    }
    this.invalidRows.set(id, { ...row, status: "failed" });
    return Promise.resolve();
  }

  save(email: OutboundEmail): Promise<void> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const stored = this.rows.get(email.id);
    if (stored === undefined) {
      return Promise.reject(new Error(`No email ${email.id}`));
    }
    this.rows.set(email.id, {
      email: copyOf(email),
      payload: email.status === "queued" ? stored.payload : null,
    });
    return Promise.resolve();
  }
}

function copyOf(email: OutboundEmail): OutboundEmail {
  return OutboundEmail.restore({
    id: email.id,
    template: email.template,
    toEmail: email.toEmail,
    status: email.status,
    attempts: email.attempts,
    nextAttemptAt: email.nextAttemptAt,
    lastError: email.lastError,
    providerMessageId: email.providerMessageId,
    sentAt: email.sentAt,
  });
}
