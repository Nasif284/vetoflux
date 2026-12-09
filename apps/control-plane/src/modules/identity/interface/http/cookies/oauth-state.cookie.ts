import { OAUTH_STATE_LIFETIME_MINUTES } from "../../../application/use-cases/start-google-sign-in.use-case.ts";
import type { CookieReply, CookieRequest } from "./refresh-token.cookie.ts";

export const OAUTH_STATE_COOKIE_NAME = "__Secure-vf_oauth";

// Only the Google routes receive it.
export const OAUTH_STATE_COOKIE_PATH = "/api/v1/auth/google";

// Security: SameSite=Lax, not Strict, because the callback is a top-level redirect from Google
// (another site) and Strict would drop the cookie. The value is sealed (AES-256-GCM), so it can
// be neither read nor changed. See docs/specs/s4-sign-in.md §12 Q9.
const ATTRIBUTES = {
  path: OAUTH_STATE_COOKIE_PATH,
  httpOnly: true,
  secure: true,
  sameSite: "lax",
} as const;

export function setOAuthStateCookie(reply: CookieReply, sealedState: string): void {
  reply.setCookie(OAUTH_STATE_COOKIE_NAME, sealedState, {
    ...ATTRIBUTES,
    maxAge: OAUTH_STATE_LIFETIME_MINUTES * 60,
  });
}

// The cookie's value, or null when the request has none.
export function readOAuthStateCookie(request: CookieRequest): string | null {
  return request.cookies[OAUTH_STATE_COOKIE_NAME] ?? null;
}

export function clearOAuthStateCookie(reply: CookieReply): void {
  reply.clearCookie(OAUTH_STATE_COOKIE_NAME, ATTRIBUTES);
}
