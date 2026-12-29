const SIGNUP_REQUEST_RETENTION_DAYS = 90;
const INVITE_RETENTION_DAYS = 30;
const EMAIL_RETENTION_DAYS = 30;
const RATE_LIMIT_WINDOW_RETENTION_DAYS = 1;
const SENT_EVENT_RETENTION_DAYS = 7;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export interface IRetentionCutoffs {
  signupRequestsCreatedBefore: Date;
  invitesFinishedBefore: Date;
  emailsFinishedBefore: Date;
  idempotencyKeysExpiredBefore: Date;
  rateLimitWindowsStartedBefore: Date;
  outboxEventsPublishedBefore: Date;
}

export class RetentionPolicy {
  cutoffs(now: Date): IRetentionCutoffs {
    return {
      signupRequestsCreatedBefore: daysBefore(now, SIGNUP_REQUEST_RETENTION_DAYS),
      invitesFinishedBefore: daysBefore(now, INVITE_RETENTION_DAYS),
      emailsFinishedBefore: daysBefore(now, EMAIL_RETENTION_DAYS),
      idempotencyKeysExpiredBefore: new Date(now.getTime()),
      rateLimitWindowsStartedBefore: daysBefore(now, RATE_LIMIT_WINDOW_RETENTION_DAYS),
      outboxEventsPublishedBefore: daysBefore(now, SENT_EVENT_RETENTION_DAYS),
    };
  }
}

function daysBefore(now: Date, days: number): Date {
  return new Date(now.getTime() - days * MILLISECONDS_PER_DAY);
}
