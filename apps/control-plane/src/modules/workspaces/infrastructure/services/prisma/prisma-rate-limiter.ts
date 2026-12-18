import { sha256 } from "@vetoflux/crypto";
import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type {
  RateLimitHit,
  RateLimiter,
} from "../../../application/ports/services/rate-limiter.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

// Security: autocommits outside any request transaction, so a failed request still counts.
export class PrismaRateLimiter implements RateLimiter {
  readonly #prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  async hit(input: RateLimitHit): Promise<{ allowed: boolean }> {
    const keyHash = sha256(`${input.scope}|${input.subject}`);
    let rows: { allowed: boolean }[];
    try {
      rows = await this.#prisma.$queryRaw<{ allowed: boolean }[]>`
        SELECT rate_limit_hit(${keyHash}::bytea, ${input.windowSeconds}::integer,
                              ${input.limit}::integer) AS allowed`;
    } catch (error) {
      // Security: a counter that cannot count never lets the request through.
      throw WorkspacesErrors.rateLimiterUnavailable(error);
    }
    return { allowed: rows[0]?.allowed === true };
  }
}
