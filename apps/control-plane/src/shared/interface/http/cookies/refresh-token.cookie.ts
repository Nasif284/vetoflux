export const REFRESH_COOKIE_NAME = "__Secure-vf_rt";

export const REFRESH_COOKIE_PATH = "/api/v1/auth";

// Repeated from identity (shared cannot import it); an identity test pins it to the token's.
export const REFRESH_COOKIE_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;

const ATTRIBUTES = {
  path: REFRESH_COOKIE_PATH,
  httpOnly: true,
  secure: true,
  sameSite: "strict",
} as const;

export interface ICookieAttributes {
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "strict" | "lax";
  maxAge?: number;
}

export interface ICookieReply {
  setCookie(name: string, value: string, options: ICookieAttributes): unknown;
  clearCookie(name: string, options: ICookieAttributes): unknown;
}

export interface ICookieRequest {
  cookies: Record<string, string | undefined>;
}

export function setRefreshCookie(reply: ICookieReply, refreshToken: string): void {
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...ATTRIBUTES,
    maxAge: REFRESH_COOKIE_MAX_AGE_SECONDS,
  });
}

export function readRefreshCookie(request: ICookieRequest): string | null {
  return request.cookies[REFRESH_COOKIE_NAME] ?? null;
}

export function clearRefreshCookie(reply: ICookieReply): void {
  reply.clearCookie(REFRESH_COOKIE_NAME, ATTRIBUTES);
}
