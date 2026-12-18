export interface PurgeExpiredRowsInput {
  batchSize: number;
}

export interface PurgeExpiredRowsResult {
  signupRequests: number;
  invites: number;
  emails: number;
  idempotencyKeys: number;
  rateLimitCounters: number;
}

export interface PurgeExpiredRows {
  execute(input: PurgeExpiredRowsInput): Promise<PurgeExpiredRowsResult>;
}

export const PURGE_EXPIRED_ROWS = Symbol("PurgeExpiredRows");
