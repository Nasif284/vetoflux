import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PrismaRateLimiter } from "../../../../../shared/infrastructure/prisma/prisma-rate-limiter.ts";
import type {
  ConnectionRateLimitAnswer,
  ConnectionRateLimiter,
} from "../../../application/ports/services/connection-rate-limiter.port.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";

const MAX_CONNECTIONS = 10;
const WINDOW_SECONDS = 60;

export class PrismaConnectionRateLimiter implements ConnectionRateLimiter {
  readonly #limiter: PrismaRateLimiter;

  constructor(limiter: PrismaRateLimiter) {
    this.#limiter = limiter;
  }

  hit(workspaceId: WorkspaceId): Promise<ConnectionRateLimitAnswer> {
    return this.#limiter.hit({
      scope: RateLimitScopes.UPSTREAM_CONNECTION,
      subject: workspaceId.value,
      limit: MAX_CONNECTIONS,
      windowSeconds: WINDOW_SECONDS,
    });
  }
}
