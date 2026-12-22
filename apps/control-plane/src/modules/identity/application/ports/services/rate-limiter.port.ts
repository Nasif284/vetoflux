import { type RateLimitScope } from "../../../domain/enums/rate-limit-scope.enum.ts";

export interface RateLimitHit {
  scope: RateLimitScope;
  subject: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitSetting {
  limit: number;
  windowSeconds: number;
}

export interface RateLimitAnswer {
  allowed: boolean;
  /** Whole seconds until the current window ends, at least 1. */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  /** Counts one hit; throws VF_DEPENDENCY_UNAVAILABLE when it cannot count, never allows. */
  hit(input: RateLimitHit): Promise<RateLimitAnswer>;
}
