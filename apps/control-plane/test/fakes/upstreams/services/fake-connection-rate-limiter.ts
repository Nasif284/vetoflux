import type {
  ConnectionRateLimitAnswer,
  ConnectionRateLimiter,
} from "../../../../src/modules/upstreams/application/ports/services/connection-rate-limiter.port.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

const LIMIT = 10;

export class FakeConnectionRateLimiter implements ConnectionRateLimiter {
  retryAfterSeconds = 30;
  readonly #counts = new Map<string, number>();
  #failure: Error | null = null;

  failWith(error: Error): void {
    this.#failure = error;
  }

  countOf(workspaceId: WorkspaceId): number {
    return this.#counts.get(workspaceId.value) ?? 0;
  }

  hit(workspaceId: WorkspaceId): Promise<ConnectionRateLimitAnswer> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    const count = this.countOf(workspaceId) + 1;
    this.#counts.set(workspaceId.value, count);
    return Promise.resolve({
      allowed: count <= LIMIT,
      retryAfterSeconds: this.retryAfterSeconds,
    });
  }
}
