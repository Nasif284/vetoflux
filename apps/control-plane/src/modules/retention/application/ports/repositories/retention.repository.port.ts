export interface IRetentionRepository {
  deleteSignupRequestsCreatedBefore(cutoff: Date, limit: number): Promise<number>;

  deleteInvitesFinishedBefore(cutoff: Date, limit: number): Promise<number>;

  deleteEmailsFinishedBefore(cutoff: Date, limit: number): Promise<number>;

  deleteIdempotencyKeysExpiredBefore(cutoff: Date, limit: number): Promise<number>;

  deleteRateLimitWindowsStartedBefore(cutoff: Date, limit: number): Promise<number>;

  /** Never an event that was not sent yet. */
  deleteOutboxEventsPublishedBefore(cutoff: Date, limit: number): Promise<number>;
}
