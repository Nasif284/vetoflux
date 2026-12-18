import { type RateLimitScope } from "../../../domain/enums/rate-limit-scope.enum.ts";

export interface RateLimitHit {
  scope: RateLimitScope;
  /** What is counted, such as a client address or a token hash in hex. */
  subject: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitSetting {
  limit: number;
  windowSeconds: number;
}

/** Counts in its own statement, so a request that fails later still counts; throws if down. */
export interface RateLimiter {
  hit(input: RateLimitHit): Promise<{ allowed: boolean }>;
}
