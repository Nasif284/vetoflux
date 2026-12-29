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

export interface IRateLimiter {
  hit(input: IRateLimitHit): Promise<{ allowed: boolean }>;
}
