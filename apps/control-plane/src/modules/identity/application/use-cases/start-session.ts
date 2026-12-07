import { newFamilyExpiresAt } from "../../domain/refresh-token.ts";
import type { AccessTokenIssuer } from "../ports/access-tokens.ts";
import type { IdGenerator } from "../ports/id-generator.ts";
import type { RefreshTokenStore } from "../ports/refresh-token-store.ts";
import type { SecureTokenFactory } from "../ports/secure-token-factory.ts";

/** Where a request came from, kept with the refresh token (db doc: ip kept 90 days). */
export interface ClientInfo {
  readonly ip: string | null;
  readonly userAgent: string | null;
}

/** What a new session hands back. The refresh token goes only into the HTTP-only cookie. */
export interface SessionTokens {
  readonly accessToken: string;
  readonly accessTokenExpiresAt: Date;
  readonly refreshToken: string;
  readonly refreshTokenExpiresAt: Date;
}

/** `refresh_tokens.user_agent` holds at most 500 characters (db doc). */
export const MAX_USER_AGENT_LENGTH = 500;

/** Cut, not refused: an odd browser header must not stop someone signing in. */
export function cutUserAgent(userAgent: string | null): string | null {
  return userAgent?.slice(0, MAX_USER_AGENT_LENGTH) ?? null;
}

/**
 * Starts a session for a user who has just proved who they are: a new token family, its first
 * refresh token (only the hash is stored) and a 15-minute access token.
 *
 * Not an endpoint: sign-up and sign-in call it inside their own unit of work, so the refresh
 * token is saved, or rolled back, together with the rest of their changes.
 */
export class StartSession {
  readonly #tokens: SecureTokenFactory;
  readonly #ids: IdGenerator;
  readonly #accessTokens: AccessTokenIssuer;

  constructor(deps: {
    tokens: SecureTokenFactory;
    ids: IdGenerator;
    accessTokens: AccessTokenIssuer;
  }) {
    this.#tokens = deps.tokens;
    this.#ids = deps.ids;
    this.#accessTokens = deps.accessTokens;
  }

  async start(
    refreshTokens: RefreshTokenStore,
    input: { userId: string; now: Date; client: ClientInfo },
  ): Promise<SessionTokens> {
    const refresh = this.#tokens.create();
    const refreshExpiresAt = newFamilyExpiresAt(input.now);

    await refreshTokens.insert({
      id: this.#ids.next(),
      userId: input.userId,
      familyId: this.#ids.next(),
      tokenHash: refresh.hash,
      expiresAt: refreshExpiresAt,
      createdAt: input.now,
      ip: input.client.ip,
      userAgent: cutUserAgent(input.client.userAgent),
    });

    const access = await this.#accessTokens.issue({ userId: input.userId, now: input.now });

    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken: refresh.token,
      refreshTokenExpiresAt: refreshExpiresAt,
    };
  }
}
