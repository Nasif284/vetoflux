import { sha256 } from "@vetoflux/crypto";
import type { PrismaClient } from "../../../generated/prisma/client.ts";
import { SharedErrors } from "../../domain/errors/shared.errors.ts";

// rate_limit_hit starts its windows with date_bin from this origin, so both sides agree.
const WINDOW_ORIGIN_MS = Date.UTC(2000, 0, 1);
const MS_PER_SECOND = 1000;

export interface IRateLimitCount {
  scope: string;
  subject: string;
  limit: number;
  windowSeconds: number;
}

export interface IRateLimitAnswer {
  allowed: boolean;
  retryAfterSeconds: number;
}

// Security: autocommits outside any request transaction, so a failed request still counts.
export class PrismaRateLimiter {
  readonly #prisma: PrismaClient;
  readonly #clock: { now(): Date };

  constructor(prisma: PrismaClient, clock: { now(): Date }) {
    this.#prisma = prisma;
    this.#clock = clock;
  }

  async hit(input: IRateLimitCount): Promise<IRateLimitAnswer> {
    const keyHash = sha256(`${input.scope}|${input.subject}`);
    let rows: { allowed: boolean }[];
    try {
      rows = await this.#prisma.$queryRaw<{ allowed: boolean }[]>`
        SELECT rate_limit_hit(${keyHash}::bytea, ${input.windowSeconds}::integer,
                              ${input.limit}::integer) AS allowed`;
    } catch (error) {
      // Security: a counter that cannot count never lets the request through.
      throw SharedErrors.rateLimiterUnavailable(error);
    }
    return {
      allowed: rows[0]?.allowed === true,
      retryAfterSeconds: this.#secondsToWindowEnd(input.windowSeconds),
    };
  }

  #secondsToWindowEnd(windowSeconds: number): number {
    const windowMs = windowSeconds * MS_PER_SECOND;
    const elapsedMs = (this.#clock.now().getTime() - WINDOW_ORIGIN_MS) % windowMs;
    return Math.max(1, Math.ceil((windowMs - elapsedMs) / MS_PER_SECOND));
  }
}
