import { DomainError } from "@vetoflux/errors";
import type {
  OutboundEmail,
  TransientFailureCategory,
} from "../../domain/entities/outbound-email.entity.ts";
import type { EmailComposer } from "../../domain/services/email-composer.ts";
import type { RetryPolicy } from "../../domain/services/retry-policy.ts";
import type { EmailPayload } from "../../domain/value-objects/email-payload.value-object.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { EmailDeliveryTransaction } from "../ports/services/email-delivery-transaction.port.ts";
import {
  EMAIL_SEND_TIMEOUT_RULE,
  type EmailSendResult,
  type EmailSender,
} from "../ports/services/email-sender.port.ts";

export interface DeliverQueuedEmailsInput {
  /** The most emails to handle in this batch; at least 1. */
  max: number;
}

/** How the emails of one batch ended. Row ids only ever go to logs, never addresses. */
export interface DeliverQueuedEmailsResult {
  sent: number;
  /** Failed for now and left queued for a later attempt. */
  retried: number;
  /** Failed for good: rejected, unreadable, expired link, or out of attempts. */
  failed: number;
}

type Outcome = keyof DeliverQueuedEmailsResult;

function transientCategoryOf(error: unknown): TransientFailureCategory {
  const isTimeout =
    error instanceof DomainError &&
    error.code === "VF_DEPENDENCY_UNAVAILABLE" &&
    (error.details ?? []).some((detail) => detail.rule === EMAIL_SEND_TIMEOUT_RULE);
  return isTimeout ? "timeout" : "provider_unavailable";
}

export class DeliverQueuedEmails {
  readonly #transaction: EmailDeliveryTransaction;
  readonly #sender: EmailSender;
  readonly #composer: EmailComposer;
  readonly #retryPolicy: RetryPolicy;
  readonly #clock: Clock;

  constructor(deps: {
    transaction: EmailDeliveryTransaction;
    sender: EmailSender;
    composer: EmailComposer;
    retryPolicy: RetryPolicy;
    clock: Clock;
  }) {
    this.#transaction = deps.transaction;
    this.#sender = deps.sender;
    this.#composer = deps.composer;
    this.#retryPolicy = deps.retryPolicy;
    this.#clock = deps.clock;
  }

  async execute(input: DeliverQueuedEmailsInput): Promise<DeliverQueuedEmailsResult> {
    if (!Number.isInteger(input.max) || input.max < 1) {
      throw new DomainError("VF_VALIDATION_FAILED", "Batch size must be a whole number of at least 1.", {
        details: [{ field: "max", rule: "range" }],
      });
    }

    const result: DeliverQueuedEmailsResult = { sent: 0, retried: 0, failed: 0 };
    for (let handled = 0; handled < input.max; handled += 1) {
      // One transaction per email, so the row lock is held only while that one email is sent.
      const outcome = await this.#transaction.run(async (repositories) => {
        const now = this.#clock.now();
        const claimed = await repositories.outboundEmails.claimNextDue(now);
        if (claimed === null) {
          return null;
        }
        const outcome = await this.#deliver(claimed.email, claimed.payload, now);
        await repositories.outboundEmails.save(claimed.email);
        return outcome;
      });
      if (outcome === null) {
        break;
      }
      result[outcome] += 1;
    }
    return result;
  }

  // Changes the email's state for one delivery attempt; the caller saves it.
  async #deliver(email: OutboundEmail, payload: EmailPayload | null, now: Date): Promise<Outcome> {
    if (payload === null) {
      email.recordPermanentFailure("payload_unreadable");
      return "failed";
    }
    // Security: a dead link is never sent, so a late retry cannot mail a link that no longer works.
    if (payload.isLinkExpiredAt(now)) {
      email.recordPermanentFailure("link_expired");
      return "failed";
    }

    const composed = this.#composer.compose(payload);
    let sendResult: EmailSendResult;
    try {
      sendResult = await this.#sender.send({
        messageId: email.id,
        to: email.toEmail,
        subject: composed.subject,
        text: composed.text,
      });
    } catch (error) {
      // Any send error counts as an attempt, so retries stay bounded even for an unexpected
      // error. Security: only a category code is stored, never the error's text, which can
      // quote the address.
      email.recordTransientFailure(transientCategoryOf(error), now, this.#retryPolicy);
      return email.status === "queued" ? "retried" : "failed";
    }

    if (sendResult.outcome === "rejected") {
      email.recordPermanentFailure("provider_rejected");
      return "failed";
    }
    email.markSent(sendResult.providerMessageId, now);
    return "sent";
  }
}
