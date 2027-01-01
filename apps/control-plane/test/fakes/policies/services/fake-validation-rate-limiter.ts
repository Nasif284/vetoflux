import type {
  IValidationRateLimitAnswer,
  IValidationRateLimiter,
} from "../../../../src/modules/policies/application/ports/services/validation-rate-limiter.port.ts";
import type { IValidationCaller } from "../../../../src/modules/policies/application/ports/services/validation-slots.port.ts";

const LIMIT = 10;

export class FakeValidationRateLimiter implements IValidationRateLimiter {
  retryAfterSeconds = 30;
  readonly callers: IValidationCaller[] = [];
  readonly #counts = new Map<string, number>();
  #failure: Error | null = null;

  failWith(error: Error): void {
    this.#failure = error;
  }

  hit(caller: IValidationCaller): Promise<IValidationRateLimitAnswer> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.callers.push(caller);
    const count = (this.#counts.get(caller.workspaceId.value) ?? 0) + 1;
    this.#counts.set(caller.workspaceId.value, count);
    return Promise.resolve({
      allowed: count <= LIMIT,
      retryAfterSeconds: this.retryAfterSeconds,
    });
  }
}
