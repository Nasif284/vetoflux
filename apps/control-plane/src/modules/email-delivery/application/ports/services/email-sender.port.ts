import { ErrorRules } from "@vetoflux/errors";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";

/** The detail rule an `EmailSender` puts on `VF_DEPENDENCY_UNAVAILABLE` when a send timed out. */
export const EMAIL_SEND_TIMEOUT_RULE = ErrorRules.TIMEOUT;

export interface EmailToSend {
  /** The outbox row id, used as the `Message-ID`, so a receiver can drop a resent duplicate. */
  messageId: string;
  to: EmailAddress;
  subject: string;
  text: string;
}

export type EmailSendResult =
  /** The provider accepted the email. */
  | { outcome: "sent"; providerMessageId: string }
  /** The provider refused the address or the message for good; sending again will not help. */
  | { outcome: "rejected" };

export interface EmailSender {
  /** Sends one email; timeouts and network errors throw VF_DEPENDENCY_UNAVAILABLE without text. */
  send(email: EmailToSend): Promise<EmailSendResult>;
}
