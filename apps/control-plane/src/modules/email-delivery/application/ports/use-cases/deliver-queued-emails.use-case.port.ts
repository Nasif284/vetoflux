export interface DeliverQueuedEmailsInput {
  /** The most emails to handle in this batch; at least 1. */
  max: number;
}

/** How the emails of one batch ended. Row ids only ever go to logs, never addresses. */
export interface DeliverQueuedEmailsResult {
  sent: number;
  /** Failed for now and left queued for a later attempt. */
  retried: number;
  /** Failed for good: rejected, unreadable, invalid row, expired link, or out of attempts. */
  failed: number;
  /** Emails whose link was off DASHBOARD_ORIGIN; above 0 means worker and API config differ. */
  linkOffOrigin: number;
}

export interface DeliverQueuedEmails {
  execute(input: DeliverQueuedEmailsInput): Promise<DeliverQueuedEmailsResult>;
}

export const DELIVER_QUEUED_EMAILS = Symbol("DeliverQueuedEmails");
