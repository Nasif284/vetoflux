import nodemailer from "nodemailer";
import type {
  EmailSendResult,
  IEmailSender,
  IEmailToSend,
} from "../../../application/ports/services/email-sender.port.ts";
import { EmailDeliveryErrors } from "../../../domain/errors/email-delivery.errors.ts";

export const SMTP_SEND_TIMEOUT_MS = 10_000;

export interface ISmtpSettings {
  host: string;
  port: number;
  requireTls: boolean;
  auth: { user: string; pass: string } | null;
  from: { name: string; address: string };
}

type SmtpTransporter = ReturnType<typeof nodemailer.createTransport>;

class SendTimedOut extends Error {}

function isPermanentRejection(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "permanent" in error && error.permanent === true
  );
}

function isNodemailerTimeout(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && error.code === "ETIMEDOUT"
  );
}

export function classifySendError(error: unknown): "timeout" | "rejected" | "unavailable" {
  if (error instanceof SendTimedOut || isNodemailerTimeout(error)) {
    return "timeout";
  }
  if (isPermanentRejection(error)) {
    return "rejected";
  }
  return "unavailable";
}

export class SmtpEmailSender implements IEmailSender {
  readonly #transporter: SmtpTransporter;
  readonly #from: { name: string; address: string };
  readonly #messageIdDomain: string;

  constructor(settings: ISmtpSettings) {
    const domain = settings.from.address.split("@")[1];
    if (domain === undefined || domain === "") {
      throw new Error("The sender address has no domain.");
    }
    this.#from = settings.from;
    this.#messageIdDomain = domain;
    this.#transporter = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: false,
      requireTLS: settings.requireTls,
      ignoreTLS: !settings.requireTls,
      tls: { rejectUnauthorized: true },
      ...(settings.auth === null ? {} : { auth: settings.auth }),
      connectionTimeout: SMTP_SEND_TIMEOUT_MS,
      greetingTimeout: SMTP_SEND_TIMEOUT_MS,
      socketTimeout: SMTP_SEND_TIMEOUT_MS,
      logger: false,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async send(email: IEmailToSend): Promise<EmailSendResult> {
    const messageId = `<${email.messageId}@${this.#messageIdDomain}>`;
    try {
      await this.#withDeadline(
        this.#transporter.sendMail({
          from: this.#from,
          to: email.to.value,
          subject: email.subject,
          text: email.text,
          messageId,
        }),
      );
      return { outcome: "sent", providerMessageId: messageId };
    } catch (error) {
      const failure = classifySendError(error);
      if (failure === "timeout") {
        throw EmailDeliveryErrors.providerTimedOut();
      }
      if (failure === "rejected") {
        return { outcome: "rejected" };
      }
      throw EmailDeliveryErrors.providerUnreachable();
    }
  }

  close(): void {
    this.#transporter.close();
  }

  async #withDeadline<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new SendTimedOut());
      }, SMTP_SEND_TIMEOUT_MS);
    });
    try {
      return await Promise.race([work, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }
}
