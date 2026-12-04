import type { SessionTokens } from "../../application/use-cases/start-session.ts";
import type { User } from "../../domain/user.ts";
import { ACCESS_TOKEN_TTL_MS } from "../../domain/session-policy.ts";

/** Public IDs carry a readable prefix (api.md); the database keeps the plain UUID. */
export const USER_ID_PREFIX = "usr_";

export interface UserJson {
  id: string;
  email: string;
  display_name: string;
  email_verified_at: string | null;
}

/** The access token for the response body. The refresh token is never here: only in the cookie. */
export interface AccessTokenJson {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
}

export function presentUser(user: User): UserJson {
  return {
    id: `${USER_ID_PREFIX}${user.id}`,
    email: user.email.value,
    display_name: user.displayName.value,
    email_verified_at: user.emailVerifiedAt?.toISOString() ?? null,
  };
}

export function presentAccessToken(session: SessionTokens): AccessTokenJson {
  return {
    access_token: session.accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_MS / 1000,
  };
}
