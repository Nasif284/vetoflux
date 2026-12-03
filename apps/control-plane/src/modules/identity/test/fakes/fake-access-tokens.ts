import type {
  AccessTokenCheck,
  AccessTokenIssuer,
  AccessTokenVerifier,
  IssuedAccessToken,
} from "../../application/ports/access-tokens.ts";
import { ACCESS_TOKEN_TTL_MS } from "../../domain/session-policy.ts";

/**
 * Access tokens without signing. Only tokens this instance issued are valid; anything else is
 * `invalid`, which is what a signature check gives for a forged token.
 */
export class FakeAccessTokens implements AccessTokenIssuer, AccessTokenVerifier {
  readonly #issued = new Map<string, { userId: string; expiresAt: Date }>();

  issue(input: { userId: string; now: Date }): Promise<IssuedAccessToken> {
    const token = `fake-access-${String(this.#issued.size + 1)}`;
    const expiresAt = new Date(input.now.getTime() + ACCESS_TOKEN_TTL_MS);
    this.#issued.set(token, { userId: input.userId, expiresAt });
    return Promise.resolve({ token, expiresAt: new Date(expiresAt) });
  }

  verify(token: string, now: Date): Promise<AccessTokenCheck> {
    const issued = this.#issued.get(token);
    if (issued === undefined) {
      return Promise.resolve({ status: "invalid" });
    }
    if (now.getTime() >= issued.expiresAt.getTime()) {
      return Promise.resolve({ status: "expired" });
    }
    return Promise.resolve({ status: "valid", userId: issued.userId });
  }
}
