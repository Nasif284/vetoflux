import type { ConnectionCaller } from "./connection-slots.port.ts";

export interface ConnectionRateLimitAnswer {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface ConnectionRateLimiter {
  /** Counts one connection test or sync against the user's limit and the workspace's. */
  hit(caller: ConnectionCaller): Promise<ConnectionRateLimitAnswer>;
}
