export interface DeliverQueuedEmailsInput {
  max: number;
}

export interface DeliverQueuedEmailsResult {
  sent: number;
  retried: number;
  failed: number;
  linkOffOrigin: number;
}

export interface DeliverQueuedEmails {
  execute(input: DeliverQueuedEmailsInput): Promise<DeliverQueuedEmailsResult>;
}

export const DELIVER_QUEUED_EMAILS = Symbol("DeliverQueuedEmails");
