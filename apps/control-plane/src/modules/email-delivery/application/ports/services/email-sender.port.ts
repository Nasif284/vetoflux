import { ErrorRules } from "@vetoflux/errors";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";

export const EMAIL_SEND_TIMEOUT_RULE = ErrorRules.TIMEOUT;

export interface IEmailToSend {
  messageId: string;
  to: EmailAddress;
  subject: string;
  text: string;
}

export type EmailSendResult =
  | { outcome: "sent"; providerMessageId: string }
  | { outcome: "rejected" };

export interface IEmailSender {
  send(email: IEmailToSend): Promise<EmailSendResult>;
}
