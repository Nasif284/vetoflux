export const REFRESH_COOKIE_NAME = "__Secure-vf_rt";

export const REFRESH_COOKIE_PATH = "/api/v1/auth";

// Shared code cannot import the identity domain, so the lifetime is repeated here. An identity
// test pins it to REFRESH_TOKEN_LIFETIME_DAYS, so the cookie never outlives the token.
export const REFRESH_COOKIE_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;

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
  maxAge?: number;
}

export interface CookieReply {
  setCookie(name: string, value: string, options: CookieAttributes): unknown;
  clearCookie(name: string, options: CookieAttributes): unknown;
}

export interface CookieRequest {
  cookies: Record<string, string | undefined>;
}

export function setRefreshCookie(reply: CookieReply, refreshToken: string): void {
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, { ...ATTRIBUTES, maxAge: REFRESH_COOKIE_MAX_AGE_SECONDS });
}

export function readRefreshCookie(request: CookieRequest): string | null {
  return request.cookies[REFRESH_COOKIE_NAME] ?? null;
}

export function clearRefreshCookie(reply: CookieReply): void {
  reply.clearCookie(REFRESH_COOKIE_NAME, ATTRIBUTES);
}
