import type { Email } from "../../domain/email.ts";

/** An email to send later. One variant per template; `invite` and `password_reset` come later. */
export interface OutboxEmail {
  readonly template: "email_verify";
  readonly toEmail: Email;
  /** Holds the one-time link, so the adapter encrypts it before it is stored (spec Q5). */
  readonly payload: { readonly verificationUrl: string };
}

/**
 * Queues an email in the same unit of work as the change that causes it, so an email is never
 * lost, and never sent for a change that was rolled back.
 */
export interface EmailOutbox {
  enqueue(email: OutboxEmail): Promise<void>;
}
