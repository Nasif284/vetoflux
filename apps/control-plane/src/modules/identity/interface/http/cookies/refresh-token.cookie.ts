import { REFRESH_TOKEN_LIFETIME_DAYS } from "../../../domain/entities/refresh-token.entity.ts";

// The `__Secure-` prefix makes browsers refuse the cookie unless it is Secure and sent over https.
export const REFRESH_COOKIE_NAME = "__Secure-vf_rt";

// Only the auth routes receive the cookie, so no other API call carries the refresh token.
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

// From the domain constant, so the browser keeps the cookie exactly as long as a token can live.
const MAX_AGE_SECONDS = REFRESH_TOKEN_LIFETIME_DAYS * 24 * 60 * 60;

// Security (spec §12 Q6): HttpOnly keeps it from page scripts; SameSite=Strict keeps it off
// requests started by other sites; no Domain makes it host-only, so no sibling host receives it.
const ATTRIBUTES = {
  path: REFRESH_COOKIE_PATH,
  httpOnly: true,
  secure: true,
  sameSite: "strict",
} as const;

export interface CookieAttributes {
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "strict" | "lax";
  // Seconds.
  maxAge?: number;
}

// Structural types for what @fastify/cookie adds, so the cookie files do not depend on Fastify.
export interface CookieReply {
  setCookie(name: string, value: string, options: CookieAttributes): unknown;
  clearCookie(name: string, options: CookieAttributes): unknown;
}

export interface CookieRequest {
  cookies: Record<string, string | undefined>;
}

export function setRefreshCookie(reply: CookieReply, refreshToken: string): void {
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, { ...ATTRIBUTES, maxAge: MAX_AGE_SECONDS });
}

// The cookie's value, or null when the request has none.
export function readRefreshCookie(request: CookieRequest): string | null {
  return request.cookies[REFRESH_COOKIE_NAME] ?? null;
}

// Same attributes as when it was set: a browser only removes a cookie whose path matches.
export function clearRefreshCookie(reply: CookieReply): void {
  reply.clearCookie(REFRESH_COOKIE_NAME, ATTRIBUTES);
}
