import type { IConnectionCaller } from "./connection-slots.port.ts";

export interface IConnectionRateLimitAnswer {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface IConnectionRateLimiter {
  /** Counts one connection test or sync against the user's limit and the workspace's. */
  hit(caller: IConnectionCaller): Promise<IConnectionRateLimitAnswer>;
}
