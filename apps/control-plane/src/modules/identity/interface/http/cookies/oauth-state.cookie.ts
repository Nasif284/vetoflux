import { OAUTH_STATE_LIFETIME_MINUTES } from "../../../application/ports/use-cases/start-google-sign-in.use-case.port.ts";
import type {
  CookieReply,
  CookieRequest,
} from "../../../../../shared/interface/http/cookies/refresh-token.cookie.ts";

export const OAUTH_STATE_COOKIE_NAME = "__Secure-vf_oauth";

export const OAUTH_STATE_COOKIE_PATH = "/api/v1/auth/google";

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

export function readOAuthStateCookie(request: CookieRequest): string | null {
  return request.cookies[OAUTH_STATE_COOKIE_NAME] ?? null;
}

export function clearOAuthStateCookie(reply: CookieReply): void {
  reply.clearCookie(OAUTH_STATE_COOKIE_NAME, ATTRIBUTES);
}
