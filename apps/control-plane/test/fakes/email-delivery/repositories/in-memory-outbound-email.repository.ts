import type {
  ClaimedEmail,
  OutboundEmailRepository,
} from "../../../../src/modules/email-delivery/application/ports/repositories/outbound-email.repository.port.ts";
import { OutboundEmail } from "../../../../src/modules/email-delivery/domain/entities/outbound-email.entity.ts";
import type { EmailPayload } from "../../../../src/modules/email-delivery/domain/value-objects/email-payload.value-object.ts";

/** One `email_outbox` row: the email and its payload (null once cleared or when unreadable). */
export interface StoredOutboundEmail {
  email: OutboundEmail;
  payload: EmailPayload | null;
}

// Rows are kept in insertion order, which stands in for `created_at`. Entries are replaced,
// never changed in place, so `snapshot`/`restore` can roll a transaction back.
export class InMemoryOutboundEmailRepository implements OutboundEmailRepository {
  rows = new Map<string, StoredOutboundEmail>();
  #failure: Error | null = null;

  failWith(error: Error): void {
    this.#failure = error;
  }

  add(email: OutboundEmail, payload: EmailPayload | null): void {
    this.rows.set(email.id, { email: copyOf(email), payload });
  }

  snapshot(): Map<string, StoredOutboundEmail> {
    return new Map(this.rows);
  }

  restore(snapshot: Map<string, StoredOutboundEmail>): void {
    this.rows = new Map(snapshot);
  }

  claimNextDue(now: Date): Promise<ClaimedEmail | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    let next: StoredOutboundEmail | null = null;
    for (const row of this.rows.values()) {
      const isDue =
        row.email.status === "queued" && row.email.nextAttemptAt.getTime() <= now.getTime();
      if (isDue && (next === null || row.email.nextAttemptAt < next.email.nextAttemptAt)) {
        next = row;
      }
    }
    return Promise.resolve(
      next === null ? null : { email: copyOf(next.email), payload: next.payload },
    );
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
