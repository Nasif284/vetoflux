// The ages from the retention table in docs/plan/db/s4-control-plane.md. The database repeats
// them in s4_system's policies (migration 20261210000000_retention).
const SIGNUP_REQUEST_RETENTION_DAYS = 90;
const INVITE_RETENTION_DAYS = 30;
const EMAIL_RETENTION_DAYS = 30;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Rows strictly older than a cutoff are deleted; a row exactly at it stays. */
export interface RetentionCutoffs {
  /** Sign-up requests created before this. */
  signupRequestsCreatedBefore: Date;
  /** Invites accepted before this, or never accepted and expired before this. */
  invitesFinishedBefore: Date;
  /** Emails sent, or failed for good, before this. */
  emailsFinishedBefore: Date;
  /** Idempotency keys that expired before this. */
  idempotencyKeysExpiredBefore: Date;
}

export class RetentionPolicy {
  cutoffs(now: Date): RetentionCutoffs {
    return {
      signupRequestsCreatedBefore: daysBefore(now, SIGNUP_REQUEST_RETENTION_DAYS),
      invitesFinishedBefore: daysBefore(now, INVITE_RETENTION_DAYS),
      emailsFinishedBefore: daysBefore(now, EMAIL_RETENTION_DAYS),
      idempotencyKeysExpiredBefore: new Date(now.getTime()),
    };
  }
}

function daysBefore(now: Date, days: number): Date {
  return new Date(now.getTime() - days * MILLISECONDS_PER_DAY);
}
