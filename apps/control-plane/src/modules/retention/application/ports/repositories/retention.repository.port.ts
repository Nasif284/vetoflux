/**
 * Deletes rows past their retention. Each method deletes at most `limit` rows strictly older
 * than `cutoff` (by its table's rule) and returns how many it deleted.
 */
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
