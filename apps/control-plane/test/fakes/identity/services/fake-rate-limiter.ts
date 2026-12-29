import type {
  IRateLimitAnswer,
  IRateLimitHit,
  IRateLimiter,
} from "../../../../src/modules/identity/application/ports/services/rate-limiter.port.ts";
import { type RateLimitScope } from "../../../../src/modules/identity/domain/enums/rate-limit-scope.enum.ts";

export class FakeRateLimiter implements IRateLimiter {
  readonly hits: IRateLimitHit[] = [];
  retryAfterSeconds = 1800;
  readonly #counts = new Map<string, number>();
  #failure: Error | null = null;

  failWith(error: Error): void {
    this.#failure = error;
  }

  countOf(scope: RateLimitScope, subject: string): number {
    return this.#counts.get(`${scope}|${subject}`) ?? 0;
  }

  hit(input: IRateLimitHit): Promise<IRateLimitAnswer> {
    this.hits.push({ ...input });
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const key = `${input.scope}|${input.subject}`;
    const count = (this.#counts.get(key) ?? 0) + 1;
    this.#counts.set(key, count);
    return Promise.resolve({
      allowed: count <= input.limit,
      retryAfterSeconds: this.retryAfterSeconds,
    });
  }
}
