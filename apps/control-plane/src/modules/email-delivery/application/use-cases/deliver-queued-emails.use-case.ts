import { DomainError, ErrorCodes } from "@vetoflux/errors";
import type { OutboundEmail } from "../../domain/entities/outbound-email.entity.ts";
import type { EmailComposer } from "../../domain/services/email-composer.ts";
import type { RetryPolicy } from "../../domain/services/retry-policy.ts";
import type { EmailPayload } from "../../domain/value-objects/email-payload.value-object.ts";
import type { PayloadProblem } from "../ports/repositories/outbound-email.repository.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { EmailDeliveryTransaction } from "../ports/services/email-delivery-transaction.port.ts";
import {
  EMAIL_SEND_TIMEOUT_RULE,
  type EmailSender,
  type EmailSendResult,
} from "../ports/services/email-sender.port.ts";
import type {
  DeliverQueuedEmails,
  DeliverQueuedEmailsInput,
  DeliverQueuedEmailsResult,
} from "../ports/use-cases/deliver-queued-emails.use-case.port.ts";
import { EmailDeliveryErrors } from "../../domain/errors/email-delivery.errors.ts";
import {
  PermanentFailureCategories,
  TransientFailureCategories,
  type TransientFailureCategory,
} from "../../domain/enums/email-failure-category.enum.ts";
import { OutboundEmailStatuses } from "../../../../shared/domain/enums/outbound-email-status.enum.ts";

type Outcome = "sent" | "retried" | "failed";

function transientCategoryOf(error: unknown): TransientFailureCategory {
  const isTimeout =
    error instanceof DomainError &&
    error.code === ErrorCodes.DEPENDENCY_UNAVAILABLE &&
    (error.details ?? []).some((detail) => detail.rule === EMAIL_SEND_TIMEOUT_RULE);
  return isTimeout
    ? TransientFailureCategories.TIMEOUT
    : TransientFailureCategories.PROVIDER_UNAVAILABLE;
}

export class DeliverQueuedEmailsUseCase implements DeliverQueuedEmails {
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
      throw EmailDeliveryErrors.batchSizeInvalid();
    }

    const result: DeliverQueuedEmailsResult = { sent: 0, retried: 0, failed: 0, linkOffOrigin: 0 };
    for (let handled = 0; handled < input.max; handled += 1) {
      // One transaction per email, so the row lock is held only while that one email is sent.
      const outcome = await this.#transaction.run(async (repositories) => {
        const now = this.#clock.now();
        const claimed = await repositories.outboundEmails.claimNextDue(now);
        if (claimed === null) {
          return null;
        }
        if (claimed.kind === "invalid_row") {
          // Marked failed, not thrown: a rollback would re-claim this row first on every poll.
          await repositories.outboundEmails.markRowInvalid(claimed.id);
          return { outcome: "failed" as const, linkOffOrigin: false };
        }
        const outcome = await this.#deliver(claimed.email, claimed.payload, now);
        await repositories.outboundEmails.save(claimed.email);
        return { outcome, linkOffOrigin: claimed.payload === "link_off_origin" };
      });
      if (outcome === null) {
        break;
      }
      result[outcome.outcome] += 1;
      if (outcome.linkOffOrigin) {
        result.linkOffOrigin += 1;
      }
    }
    return result;
  }

  // Changes the email's state for one delivery attempt; the caller saves it.
  async #deliver(
    email: OutboundEmail,
    payload: EmailPayload | PayloadProblem,
    now: Date,
  ): Promise<Outcome> {
    if (payload === "unreadable") {
      email.recordPermanentFailure(PermanentFailureCategories.PAYLOAD_UNREADABLE);
      return "failed";
    }
    // Kept with backoff: likely a worker DASHBOARD_ORIGIN mismatch; the retry limit still ends it.
    if (payload === "link_off_origin") {
      email.recordTransientFailure(
        TransientFailureCategories.LINK_OFF_ORIGIN,
        now,
        this.#retryPolicy,
      );
      return email.status === OutboundEmailStatuses.QUEUED ? "retried" : "failed";
    }
    // Security: a dead link is never sent, so a late retry cannot mail a link that no longer works.
    if (payload.isLinkExpiredAt(now)) {
      email.recordPermanentFailure(PermanentFailureCategories.LINK_EXPIRED);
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
      // Every send error is an attempt, so retries stay bounded. Security: store a code, no text.
      email.recordTransientFailure(transientCategoryOf(error), now, this.#retryPolicy);
      return email.status === OutboundEmailStatuses.QUEUED ? "retried" : "failed";
    }

    if (sendResult.outcome === "rejected") {
      email.recordPermanentFailure(PermanentFailureCategories.PROVIDER_REJECTED);
      return "failed";
    }
    email.markSent(sendResult.providerMessageId, now);
    return "sent";
  }
}
