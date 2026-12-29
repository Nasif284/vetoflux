import { DomainError, ErrorCodes } from "@vetoflux/errors";
import type { OutboundEmail } from "../../domain/entities/outbound-email.entity.ts";
import type { EmailComposer } from "../../domain/services/email-composer.ts";
import type { RetryPolicy } from "../../domain/services/retry-policy.ts";
import type { EmailPayload } from "../../domain/value-objects/email-payload.value-object.ts";
import type { PayloadProblem } from "../ports/repositories/outbound-email.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IEmailDeliveryTransaction } from "../ports/services/email-delivery-transaction.port.ts";
import {
  EMAIL_SEND_TIMEOUT_RULE,
  type IEmailSender,
  type EmailSendResult,
} from "../ports/services/email-sender.port.ts";
import type {
  IDeliverQueuedEmails,
  IDeliverQueuedEmailsInput,
  IDeliverQueuedEmailsResult,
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

export class DeliverQueuedEmailsUseCase implements IDeliverQueuedEmails {
  readonly #transaction: IEmailDeliveryTransaction;
  readonly #sender: IEmailSender;
  readonly #composer: EmailComposer;
  readonly #retryPolicy: RetryPolicy;
  readonly #clock: IClock;

  constructor(deps: {
    transaction: IEmailDeliveryTransaction;
    sender: IEmailSender;
    composer: EmailComposer;
    retryPolicy: RetryPolicy;
    clock: IClock;
  }) {
    this.#transaction = deps.transaction;
    this.#sender = deps.sender;
    this.#composer = deps.composer;
    this.#retryPolicy = deps.retryPolicy;
    this.#clock = deps.clock;
  }

  async execute(input: IDeliverQueuedEmailsInput): Promise<IDeliverQueuedEmailsResult> {
    if (!Number.isInteger(input.max) || input.max < 1) {
      throw EmailDeliveryErrors.batchSizeInvalid();
    }

    const result: IDeliverQueuedEmailsResult = { sent: 0, retried: 0, failed: 0, linkOffOrigin: 0 };
    for (let handled = 0; handled < input.max; handled += 1) {
      const outcome = await this.#transaction.run(async (repositories) => {
        const now = this.#clock.now();
        const claimed = await repositories.outboundEmails.claimNextDue(now);
        if (claimed === null) {
          return null;
        }
        if (claimed.kind === "invalid_row") {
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

  async #deliver(
    email: OutboundEmail,
    payload: EmailPayload | PayloadProblem,
    now: Date,
  ): Promise<Outcome> {
    if (payload === "unreadable") {
      email.recordPermanentFailure(PermanentFailureCategories.PAYLOAD_UNREADABLE);
      return "failed";
    }
    if (payload === "link_off_origin") {
      email.recordTransientFailure(
        TransientFailureCategories.LINK_OFF_ORIGIN,
        now,
        this.#retryPolicy,
      );
      return email.status === OutboundEmailStatuses.QUEUED ? "retried" : "failed";
    }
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
