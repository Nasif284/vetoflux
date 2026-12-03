import { REFRESH_TOKEN_TTL_MS } from "./session-policy.ts";

/** The stored facts about one refresh token that the refresh decision needs. */
export interface RefreshTokenRecord {
  readonly id: string;
  readonly userId: string;
  /** Shared by every token from one sign-in, so reuse can revoke them all at once. */
  readonly familyId: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  /** Set when the token was rotated. A rotated token must never be presented again. */
  readonly replacedById: string | null;
}

/**
 * - `rotate`: valid; issue a successor.
 * - `reused`: already rotated, so someone else holds a copy; revoke the whole family.
 * - `revoked`, `expired`, `unknown`: refuse, issue nothing.
 */
export type RefreshDecision = "rotate" | "reused" | "revoked" | "expired" | "unknown";

/**
 * Decides what to do with a presented refresh token. Only `rotate` lets the caller continue.
 *
 * The order matters. `reused` is checked first: a rotated token coming back is evidence that
 * it was stolen, however old it is or whether it was revoked since (spec Q7), so the family
 * is revoked even then.
 */
export function decideRefresh(record: RefreshTokenRecord | null, now: Date): RefreshDecision {
  if (record === null) {
    return "unknown";
  }
  if (record.replacedById !== null) {
    return "reused";
  }
  // Any revokedAt counts, even one in the future: revocation is a fact, not a schedule.
  if (record.revokedAt !== null) {
    return "revoked";
  }
  if (now.getTime() >= record.expiresAt.getTime()) {
    return "expired";
  }
  return "rotate";
}

/** When a new sign-in's token family expires. */
export function newFamilyExpiresAt(now: Date): Date {
  return new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
}

/**
 * A rotated-in token keeps its family's expiry (absolute lifetime, spec Q7), so refreshing
 * never extends a session. A new Date, so the caller cannot change the record through it.
 */
export function successorExpiresAt(record: RefreshTokenRecord): Date {
  return new Date(record.expiresAt);
}
