import type { PrismaRateLimiter } from "../../../../../shared/infrastructure/prisma/prisma-rate-limiter.ts";
import type {
  IValidationRateLimitAnswer,
  IValidationRateLimiter,
} from "../../../application/ports/services/validation-rate-limiter.port.ts";
import type { IValidationCaller } from "../../../application/ports/services/validation-slots.port.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";

const MAX_PER_WORKSPACE = 10;
const MAX_PER_USER = 20;
const WINDOW_SECONDS = 60;

export class PrismaValidationRateLimiter implements IValidationRateLimiter {
  readonly #limiter: PrismaRateLimiter;

  constructor(limiter: PrismaRateLimiter) {
    this.#limiter = limiter;
  }

  async hit({ workspaceId, userId }: IValidationCaller): Promise<IValidationRateLimitAnswer> {
    // Security: a user can create workspaces, so a limit per workspace alone does not hold them.
    const forUser = await this.#limiter.hit({
      scope: RateLimitScopes.POLICY_VALIDATION_USER,
      subject: userId.value,
      limit: MAX_PER_USER,
      windowSeconds: WINDOW_SECONDS,
    });
    if (!forUser.allowed) {
      return forUser;
    }
    return this.#limiter.hit({
      scope: RateLimitScopes.POLICY_VALIDATION,
      subject: workspaceId.value,
      limit: MAX_PER_WORKSPACE,
      windowSeconds: WINDOW_SECONDS,
    });
  }
}
