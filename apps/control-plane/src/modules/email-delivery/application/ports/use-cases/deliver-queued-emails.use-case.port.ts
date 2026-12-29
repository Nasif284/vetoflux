export interface IDeliverQueuedEmailsInput {
  max: number;
}

export interface IDeliverQueuedEmailsResult {
  sent: number;
  retried: number;
  failed: number;
  linkOffOrigin: number;
}

export interface IDeliverQueuedEmails {
  execute(input: IDeliverQueuedEmailsInput): Promise<IDeliverQueuedEmailsResult>;
}

export const DELIVER_QUEUED_EMAILS = Symbol("DeliverQueuedEmails");
