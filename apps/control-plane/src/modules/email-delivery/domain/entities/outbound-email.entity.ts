import { DomainError } from "@vetoflux/errors";
import type { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { RetryPolicy } from "../services/retry-policy.ts";
import type { EmailTemplate } from "../value-objects/email-template.value-object.ts";

export type OutboundEmailStatus = "queued" | "sent" | "failed";

/**
 * The send may work later: the row stays queued until the attempts run out. `link_off_origin`
 * is here because it means the worker's DASHBOARD_ORIGIN is wrong, which an operator can fix.
 */
export type TransientFailureCategory = "provider_unavailable" | "timeout" | "link_off_origin";

/** The row fails for good. */
export type PermanentFailureCategory = "provider_rejected" | "payload_unreadable" | "link_expired";

// Security: the stored error is always one of these codes, never the provider's text, which can
// quote the recipient's address.
// `row_invalid` is set only by storage, for a row that cannot be loaded as an OutboundEmail.
export type EmailFailureCategory = TransientFailureCategory | PermanentFailureCategory | "row_invalid";

interface OutboundEmailState {
  id: string;
  template: EmailTemplate;
  toEmail: EmailAddress;
  status: OutboundEmailStatus;
  attempts: number;
  nextAttemptAt: Date;
  lastError: EmailFailureCategory | null;
  providerMessageId: string | null;
  sentAt: Date | null;
}

/** Every stored field, for loading a row back from storage. */
export type RestoreOutboundEmailInput = OutboundEmailState;

function copyDate(date: Date): Date;
function copyDate(date: Date | null): Date | null;
function copyDate(date: Date | null): Date | null {
  return date === null ? null : new Date(date.getTime());
}

export class OutboundEmail {
  readonly #state: OutboundEmailState;

  private constructor(state: OutboundEmailState) {
    this.#state = state;
  }

  // No factory that creates a row: the API queues emails, the worker only loads and updates them.
  static restore(input: RestoreOutboundEmailInput): OutboundEmail {
    return new OutboundEmail({
      ...input,
      nextAttemptAt: copyDate(input.nextAttemptAt),
      sentAt: copyDate(input.sentAt),
    });
  }

  get id(): string {
    return this.#state.id;
  }

  get template(): EmailTemplate {
    return this.#state.template;
  }

  get toEmail(): EmailAddress {
    return this.#state.toEmail;
  }

  get status(): OutboundEmailStatus {
    return this.#state.status;
  }

  get attempts(): number {
    return this.#state.attempts;
  }

  get nextAttemptAt(): Date {
    return copyDate(this.#state.nextAttemptAt);
  }

  get lastError(): EmailFailureCategory | null {
    return this.#state.lastError;
  }

  get providerMessageId(): string | null {
    return this.#state.providerMessageId;
  }

  get sentAt(): Date | null {
    return copyDate(this.#state.sentAt);
  }

  markSent(providerMessageId: string, now: Date): void {
    this.#assertQueued();
    this.#state.attempts += 1;
    this.#state.status = "sent";
    this.#state.providerMessageId = providerMessageId;
    this.#state.sentAt = copyDate(now);
  }

  recordTransientFailure(category: TransientFailureCategory, now: Date, policy: RetryPolicy): void {
    this.#assertQueued();
    const attempts = this.#state.attempts + 1;
    const nextAttemptAt = policy.nextAttemptAt(attempts, now);
    this.#state.attempts = attempts;
    this.#state.lastError = category;
    if (nextAttemptAt === null) {
      this.#state.status = "failed";
    } else {
      this.#state.nextAttemptAt = nextAttemptAt;
    }
  }

  recordPermanentFailure(category: PermanentFailureCategory): void {
    this.#assertQueued();
    // Only a provider rejection followed a real send; an unreadable payload or a dead link
    // means nothing was sent, so it is not counted as an attempt.
    if (category === "provider_rejected") {
      this.#state.attempts += 1;
    }
    this.#state.status = "failed";
    this.#state.lastError = category;
  }

  // Security: only a queued row may change, so a bug cannot send an email twice or reopen a
  // failed one.
  #assertQueued(): void {
    if (this.#state.status !== "queued") {
      throw new DomainError("VF_CONFLICT", "This email is no longer queued.");
    }
  }
}
