import { errors, jwtVerify, SignJWT } from "jose";
import type {
  AccessTokenSigner,
  SignedAccessToken,
} from "../../../application/ports/services/access-token-signer.port.ts";
import type {
  AccessTokenVerification,
  AccessTokenVerifier,
} from "../../../application/ports/services/access-token-verifier.port.ts";
import type { Clock } from "../../../application/ports/services/clock.port.ts";
import type { IdGenerator } from "../../../application/ports/services/id-generator.port.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

const ALGORITHM = "HS256";
const TOKEN_TYPE = "at+jwt";
const MIN_KEY_BYTES = 32;
const REQUIRED_CLAIMS = ["iss", "aud", "sub", "sid", "jti", "iat", "exp"];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MS_PER_SECOND = 1000;

export interface AccessTokenSettings {
  signingKey: Uint8Array;
  issuer: string;
  audience: string;
  ttlSeconds: number;
}

export class JoseAccessTokens implements AccessTokenSigner, AccessTokenVerifier {
  readonly #key: Uint8Array;
  readonly #issuer: string;
  readonly #audience: string;
  readonly #ttlSeconds: number;
  readonly #clock: Clock;
  readonly #ids: IdGenerator;

  constructor(settings: AccessTokenSettings, clock: Clock, ids: IdGenerator) {
    if (settings.signingKey.length < MIN_KEY_BYTES) {
      throw new Error(`Access-token signing key must be at least ${String(MIN_KEY_BYTES)} bytes.`);
    }
    this.#key = settings.signingKey.slice();
    this.#issuer = settings.issuer;
    this.#audience = settings.audience;
    this.#ttlSeconds = settings.ttlSeconds;
    this.#clock = clock;
    this.#ids = ids;
  }

  async sign(claims: { userId: UserId; sessionFamilyId: string }): Promise<SignedAccessToken> {
    const issuedAt = Math.floor(this.#clock.now().getTime() / MS_PER_SECOND);
    const expiresAt = issuedAt + this.#ttlSeconds;
    const token = await new SignJWT({ sid: claims.sessionFamilyId })
      .setProtectedHeader({ alg: ALGORITHM, typ: TOKEN_TYPE })
      .setIssuer(this.#issuer)
      .setAudience(this.#audience)
      .setSubject(claims.userId.value)
      .setJti(this.#ids.newId())
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .sign(this.#key);
    return { token, expiresAt: new Date(expiresAt * MS_PER_SECOND) };
  }

  async verify(token: string): Promise<AccessTokenVerification> {
    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(token, this.#key, {
        algorithms: [ALGORITHM],
        typ: TOKEN_TYPE,
        issuer: this.#issuer,
        audience: this.#audience,
        requiredClaims: REQUIRED_CLAIMS,
        currentDate: this.#clock.now(),
      }));
    } catch (error) {
      if (error instanceof errors.JWTExpired) {
        return { outcome: "expired" };
      }
      if (error instanceof errors.JOSEError) {
        return { outcome: "invalid" };
      }
      throw error;
    }

    const { sub, sid } = payload;
    if (
      typeof sub !== "string" ||
      !UUID_PATTERN.test(sub) ||
      typeof sid !== "string" ||
      !UUID_PATTERN.test(sid)
    ) {
      return { outcome: "invalid" };
    }
    return {
      outcome: "valid",
      claims: { userId: UserId.create(sub), sessionFamilyId: sid },
    };
  }
}
