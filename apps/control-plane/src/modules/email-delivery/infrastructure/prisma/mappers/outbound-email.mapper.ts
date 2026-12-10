import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import {
  type EmailFailureCategory,
  OutboundEmail,
  type OutboundEmailStatus,
} from "../../../domain/entities/outbound-email.entity.ts";
import { EmailTemplate } from "../../../domain/value-objects/email-template.value-object.ts";

/** One `email_outbox` row as the claim query selects it. */
export interface OutboundEmailRow {
  id: string;
  template: string;
  toEmail: string;
  status: string;
  attempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: Date | null;
  payloadEnc: Uint8Array | null;
}

const STATUSES: readonly string[] = ["queued", "sent", "failed"] satisfies OutboundEmailStatus[];

const FAILURE_CATEGORIES: readonly string[] = [
  "provider_rejected",
  "provider_unavailable",
  "timeout",
  "payload_unreadable",
  "link_expired",
  "link_off_origin",
  "row_invalid",
] satisfies EmailFailureCategory[];

function isStatus(raw: string): raw is OutboundEmailStatus {
  return STATUSES.includes(raw);
}

function isFailureCategory(raw: string): raw is EmailFailureCategory {
  return FAILURE_CATEGORIES.includes(raw);
}

export const OutboundEmailMapper = {
  toDomain(row: OutboundEmailRow): OutboundEmail {
    try {
      if (!isStatus(row.status)) {
        throw new Error("Unknown email status.");
      }
      if (row.lastError !== null && !isFailureCategory(row.lastError)) {
        throw new Error("Unknown email failure category.");
      }
      return OutboundEmail.restore({
        id: row.id,
        template: EmailTemplate.create(row.template),
        toEmail: EmailAddress.create(row.toEmail),
        status: row.status,
        attempts: row.attempts,
        nextAttemptAt: row.nextAttemptAt,
        lastError: row.lastError,
        providerMessageId: row.providerMessageId,
        sentAt: row.sentAt,
      });
    } catch (error) {
      // A stored row that breaks a domain rule is a server fault: a plain Error, so the worker
      // logs it as an internal error instead of treating it as bad input.
      throw new Error("A stored outbound email row is not valid.", { cause: error });
    }
  },
};
