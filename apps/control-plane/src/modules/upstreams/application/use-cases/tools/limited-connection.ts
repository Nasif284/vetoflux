import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { ConnectionRateLimiter } from "../../ports/services/connection-rate-limiter.port.ts";
import type {
  ConnectionCaller,
  ConnectionSlots,
} from "../../ports/services/connection-slots.port.ts";

const BUSY_RETRY_SECONDS = 5;

export interface ConnectionLimits {
  slots: ConnectionSlots;
  rateLimiter: ConnectionRateLimiter;
}

/** Runs one connection test or sync, or refuses it when the caller is over a limit. */
export async function runLimited<T>(
  { slots, rateLimiter }: ConnectionLimits,
  caller: ConnectionCaller,
  work: () => Promise<T>,
): Promise<T> {
  // Security: refused at once, because waiting calls would pile up behind a slow upstream.
  const release = slots.acquire(caller);
  if (release === null) {
    throw UpstreamsErrors.connectionRateLimited(BUSY_RETRY_SECONDS);
  }
  try {
    const { allowed, retryAfterSeconds } = await rateLimiter.hit(caller);
    if (!allowed) {
      throw UpstreamsErrors.connectionRateLimited(retryAfterSeconds);
    }
    return await work();
  } finally {
    release();
  }
}
