export interface PurgeExpiredRowsInput {
  /** The most rows one delete statement removes; at least 1. */
  batchSize: number;
}

/** How many rows were deleted from each table. */
export interface PurgeExpiredRowsResult {
  signupRequests: number;
  invites: number;
  emails: number;
  idempotencyKeys: number;
}

export interface PurgeExpiredRows {
  execute(input: PurgeExpiredRowsInput): Promise<PurgeExpiredRowsResult>;
}

export const PURGE_EXPIRED_ROWS = Symbol("PurgeExpiredRows");
