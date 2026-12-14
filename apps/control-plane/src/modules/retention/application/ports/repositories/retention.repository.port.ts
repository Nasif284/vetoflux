/** Each method deletes at most `limit` rows older than `cutoff` and returns the count. */
export interface RetentionRepository {
  /** Sign-up requests created before `cutoff`. */
  deleteSignupRequestsCreatedBefore(cutoff: Date, limit: number): Promise<number>;

  /** Invites accepted before `cutoff`, or never accepted and expired before it. */
  deleteInvitesFinishedBefore(cutoff: Date, limit: number): Promise<number>;

  /** Sent emails sent before `cutoff`; failed ones whose last attempt fell due before it. Never a queued one. */
  deleteEmailsFinishedBefore(cutoff: Date, limit: number): Promise<number>;

  /** Idempotency keys that expired before `cutoff`. */
  deleteIdempotencyKeysExpiredBefore(cutoff: Date, limit: number): Promise<number>;
}
