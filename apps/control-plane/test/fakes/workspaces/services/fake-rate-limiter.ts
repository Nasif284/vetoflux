import type {
  IRateLimitHit,
  IRateLimiter,
} from "../../../../src/modules/workspaces/application/ports/services/rate-limiter.port.ts";
import { type RateLimitScope } from "../../../../src/modules/workspaces/domain/enums/rate-limit-scope.enum.ts";

export class FakeRateLimiter implements IRateLimiter {
  readonly hits: IRateLimitHit[] = [];
  readonly #counts = new Map<string, number>();
  readonly #refused = new Set<RateLimitScope>();
  #failure: Error | null = null;

  refuse(scope: RateLimitScope): void {
    this.#refused.add(scope);
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  countOf(scope: RateLimitScope, subject: string): number {
    return this.#counts.get(`${scope}|${subject}`) ?? 0;
  }

  hit(input: IRateLimitHit): Promise<{ allowed: boolean }> {
    this.hits.push({ ...input });
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const key = `${input.scope}|${input.subject}`;
    const count = (this.#counts.get(key) ?? 0) + 1;
    this.#counts.set(key, count);
    return Promise.resolve({ allowed: !this.#refused.has(input.scope) && count <= input.limit });
  }
}
