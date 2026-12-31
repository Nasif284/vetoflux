import type { IValidationCaller } from "./validation-slots.port.ts";

export interface IValidationRateLimitAnswer {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface IValidationRateLimiter {
  /** Counts one validation against the user's limit and the workspace's. */
  hit(caller: IValidationCaller): Promise<IValidationRateLimitAnswer>;
}
