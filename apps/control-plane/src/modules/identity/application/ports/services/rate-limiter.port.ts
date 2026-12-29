import { type RateLimitScope } from "../../../domain/enums/rate-limit-scope.enum.ts";

export interface IRateLimitHit {
  scope: RateLimitScope;
  subject: string;
  limit: number;
  windowSeconds: number;
}

export interface IRateLimitSetting {
  limit: number;
  windowSeconds: number;
}

export interface IRateLimitAnswer {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface IRateLimiter {
  /** Counts one hit; throws VF_DEPENDENCY_UNAVAILABLE when it cannot count, never allows. */
  hit(input: IRateLimitHit): Promise<IRateLimitAnswer>;
}
