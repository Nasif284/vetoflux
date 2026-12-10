import { DomainError } from "@vetoflux/errors";
import nodemailer from "nodemailer";
import {
  EMAIL_SEND_TIMEOUT_RULE,
  type EmailSendResult,
  type EmailSender,
  type EmailToSend,
} from "../../application/ports/services/email-sender.port.ts";

export const SMTP_SEND_TIMEOUT_MS = 10_000;

export interface SmtpSettings {
  host: string;
  port: number;
  /** true: STARTTLS is required and the certificate verified; false only for local Mailpit. */
  requireTls: boolean;
  auth: { user: string; pass: string } | null;
  from: { name: string; address: string };
}

type SmtpTransporter = ReturnType<typeof nodemailer.createTransport>;

class SendTimedOut extends Error {}

// Security: no `cause` and a fixed message, because the provider's reply can quote the
// recipient's address, and errors reach the logs.
function unavailable(rule?: string): DomainError {
  return new DomainError(
    "VF_DEPENDENCY_UNAVAILABLE",
    "The email provider could not be reached.",
    rule === undefined ? {} : { details: [{ field: "email", rule }] },
  );
}

// nodemailer sets `permanent` only on an SMTP reply: true for 5xx (except 503).
function isPermanentRejection(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "permanent" in error && error.permanent === true
  );
}

// nodemailer reports each of its own timeouts (connection, greeting, socket) with this code.
function isNodemailerTimeout(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && error.code === "ETIMEDOUT"
  );
}

/**
 * Sorts a failed send. nodemailer's step timeouts and the sender's own deadline are both 10
 * seconds and can fire in either order, so both count as a timeout.
 */
export function classifySendError(error: unknown): "timeout" | "rejected" | "unavailable" {
  if (error instanceof SendTimedOut || isNodemailerTimeout(error)) {
    return "timeout";
  }
  if (isPermanentRejection(error)) {
    return "rejected";
  }
  return "unavailable";
}

export class SmtpEmailSender implements EmailSender {
  readonly #transporter: SmtpTransporter;
  readonly #from: { name: string; address: string };
  readonly #messageIdDomain: string;

  constructor(settings: SmtpSettings) {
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
      // Security: with requireTls the send fails unless the server upgrades to TLS with a valid
      // certificate, so an email (and its one-time link) is never sent in clear.
      requireTLS: settings.requireTls,
      ignoreTLS: !settings.requireTls,
      tls: { rejectUnauthorized: true },
      ...(settings.auth === null ? {} : { auth: settings.auth }),
      connectionTimeout: SMTP_SEND_TIMEOUT_MS,
      greetingTimeout: SMTP_SEND_TIMEOUT_MS,
      socketTimeout: SMTP_SEND_TIMEOUT_MS,
      // Security: nodemailer's own logger would print addresses and replies.
      logger: false,
      // Security: a message field can never make nodemailer read a local file or fetch a URL.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async send(email: EmailToSend): Promise<EmailSendResult> {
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
        throw unavailable(EMAIL_SEND_TIMEOUT_RULE);
      }
      if (failure === "rejected") {
        return { outcome: "rejected" };
      }
      throw unavailable();
    }
  }

  close(): void {
    this.#transporter.close();
  }

  // One deadline for the whole send; nodemailer's own timeouts cover each step only.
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
