import { SignJWT, errors, jwtVerify } from "jose";
import type {
  AccessTokenCheck,
  AccessTokenIssuer,
  AccessTokenVerifier,
  IssuedAccessToken,
} from "../../application/ports/access-tokens.ts";
import type { IdGenerator } from "../../application/ports/id-generator.ts";
import { ACCESS_TOKEN_TTL_MS } from "../../domain/session-policy.ts";

/** Who the token is for. Only S4 accepts these tokens (spec Q6). */
export const ACCESS_TOKEN_AUDIENCE = "vetoflux-control-plane";

// Spec Q6. One algorithm, fixed: the verifier never lets the token's header choose, so
// `alg: none` or a switch to another algorithm is refused.
const ALGORITHM = "HS256";
// "at+jwt" (RFC 9068) marks an access token, so no other kind of JWT signed with the same key
// is ever accepted as one.
const TOKEN_TYPE = "at+jwt";
const KEY_ID = "1";
const MIN_KEY_BYTES = 32;
// Pods' clocks may differ a little; 5 seconds either way is accepted (spec Q6).
const CLOCK_TOLERANCE_SECONDS = 5;

export interface JoseAccessTokensOptions {
  /** JWT_SIGNING_KEY from config: a secret of at least 32 bytes. */
  readonly signingKey: Uint8Array;
  /** API_PUBLIC_URL: the `iss` written into, and required of, every token. */
  readonly issuer: string;
  /** Makes each token's `jti`. */
  readonly ids: IdGenerator;
}

/** Issues and checks the 15-minute access tokens (HS256 JWTs signed with `jose`). */
export class JoseAccessTokens implements AccessTokenIssuer, AccessTokenVerifier {
  readonly #key: Uint8Array;
  readonly #issuer: string;
  readonly #ids: IdGenerator;

  constructor(options: JoseAccessTokensOptions) {
    // HS256 with a short key can be brute-forced; refuse to start rather than sign weakly.
    if (options.signingKey.length < MIN_KEY_BYTES) {
      throw new RangeError(
        `the access-token signing key must be at least ${String(MIN_KEY_BYTES)} bytes`,
      );
    }
    this.#key = new Uint8Array(options.signingKey); // our own copy
    this.#issuer = options.issuer;
    this.#ids = options.ids;
  }

  async issue(input: { userId: string; now: Date }): Promise<IssuedAccessToken> {
    const issuedAt = Math.floor(input.now.getTime() / 1000);
    const expiresAtSeconds = issuedAt + ACCESS_TOKEN_TTL_MS / 1000;
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: ALGORITHM, typ: TOKEN_TYPE, kid: KEY_ID })
      .setSubject(input.userId)
      .setIssuer(this.#issuer)
      .setAudience(ACCESS_TOKEN_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAtSeconds)
      .setJti(this.#ids.next())
      .sign(this.#key);
    return { token, expiresAt: new Date(expiresAtSeconds * 1000) };
  }

  async verify(token: string, now: Date): Promise<AccessTokenCheck> {
    try {
      const { payload } = await jwtVerify(token, this.#key, {
        algorithms: [ALGORITHM],
        typ: TOKEN_TYPE,
        issuer: this.#issuer,
        audience: ACCESS_TOKEN_AUDIENCE,
        requiredClaims: ["sub", "iat", "exp", "jti"],
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        currentDate: now,
      });
      if (typeof payload.sub !== "string" || payload.sub === "") {
        return { status: "invalid" };
      }
      return { status: "valid", userId: payload.sub };
    } catch (error) {
      // jose checks the signature before the claims, so "expired" is only ever reported for a
      // token we really signed.
      if (error instanceof errors.JWTExpired) {
        return { status: "expired" };
      }
      // Every other failure (bad signature, wrong algorithm, issuer, audience or type,
      // malformed) looks the same to the caller: nothing to learn from which check failed.
      return { status: "invalid" };
    }
  }
}
