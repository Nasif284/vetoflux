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

export interface RateLimiter {
  hit(input: RateLimitHit): Promise<{ allowed: boolean }>;
}
