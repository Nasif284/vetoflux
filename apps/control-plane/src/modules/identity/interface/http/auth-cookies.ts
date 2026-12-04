import type { FastifyReply, FastifyRequest } from "fastify";
import { ACCESS_TOKEN_TTL_MS } from "../../domain/session-policy.ts";
import type { SessionTokens } from "../../application/use-cases/start-session.ts";

/** The refresh-token cookie (spec §4.6, Q8). */
export const REFRESH_COOKIE = "vf_refresh";

const REFRESH_COOKIE_OPTIONS = {
  // JavaScript cannot read it, so an XSS bug cannot steal the session.
  httpOnly: true,
  // Sent over HTTPS only. Browsers treat http://localhost as secure, so local dev still works.
  secure: true,
  // Not sent on any request started by another site: the first CSRF defence.
  sameSite: "strict",
  // Only the auth routes receive it; no other S4 route ever sees the refresh token.
  path: "/api/v1/auth",
  // No `domain`: a host-only cookie, never shared with subdomains.
} as const;

export function readRefreshCookie(request: FastifyRequest): string | undefined {
  const value = request.cookies[REFRESH_COOKIE];
  return value === "" ? undefined : value;
}

export function setRefreshCookie(reply: FastifyReply, session: SessionTokens): void {
  void reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
    ...REFRESH_COOKIE_OPTIONS,
    maxAge: secondsLeft(session),
  });
}

export function clearRefreshCookie(reply: FastifyReply): void {
  void reply.clearCookie(REFRESH_COOKIE, REFRESH_COOKIE_OPTIONS);
}

/**
 * The cookie lives exactly as long as the refresh token. A token's expiry is fixed at sign-in
 * (spec Q7), so a rotated cookie gets the time left, not a fresh 14 days. The session's "now"
 * is when its access token was issued: its expiry minus the access-token lifetime.
 */
function secondsLeft(session: SessionTokens): number {
  const issuedAtMs = session.accessTokenExpiresAt.getTime() - ACCESS_TOKEN_TTL_MS;
  const leftMs = session.refreshTokenExpiresAt.getTime() - issuedAtMs;
  return Math.max(0, Math.floor(leftMs / 1000));
}
