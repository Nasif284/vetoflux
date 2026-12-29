import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { OutboundEmail } from "../../../domain/entities/outbound-email.entity.ts";
import { EmailTemplate } from "../../../domain/value-objects/email-template.value-object.ts";
import {
  OUTBOUND_EMAIL_STATUS_VALUES,
  type OutboundEmailStatus,
} from "../../../../../shared/domain/enums/outbound-email-status.enum.ts";
import {
  EMAIL_FAILURE_CATEGORY_VALUES,
  type EmailFailureCategory,
} from "../../../domain/enums/email-failure-category.enum.ts";

export interface IOutboundEmailRow {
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

function isStatus(raw: string): raw is OutboundEmailStatus {
  return (OUTBOUND_EMAIL_STATUS_VALUES as readonly string[]).includes(raw);
}

function isFailureCategory(raw: string): raw is EmailFailureCategory {
  return (EMAIL_FAILURE_CATEGORY_VALUES as readonly string[]).includes(raw);
}

export const OutboundEmailMapper = {
  toDomain(row: IOutboundEmailRow): OutboundEmail {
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
      throw new Error("A stored outbound email row is not valid.", { cause: error });
    }
  },
};
