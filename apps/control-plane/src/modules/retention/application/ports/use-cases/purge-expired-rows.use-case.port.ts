export interface IPurgeExpiredRowsInput {
  batchSize: number;
}

export interface IPurgeExpiredRowsResult {
  signupRequests: number;
  invites: number;
  emails: number;
  idempotencyKeys: number;
  rateLimitCounters: number;
  outboxEvents: number;
}

export interface IPurgeExpiredRows {
  execute(input: IPurgeExpiredRowsInput): Promise<IPurgeExpiredRowsResult>;
}

export const PURGE_EXPIRED_ROWS = Symbol("PurgeExpiredRows");
