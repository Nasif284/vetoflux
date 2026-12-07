import { SignJWT, UnsecuredJWT, decodeJwt, decodeProtectedHeader, type JWTPayload } from "jose";
import { describe, expect, it } from "vitest";
import type { IdGenerator } from "../../application/ports/id-generator.ts";
import { ACCESS_TOKEN_TTL_MS } from "../../domain/session-policy.ts";
import { ACCESS_TOKEN_AUDIENCE, JoseAccessTokens } from "./jose-access-tokens.ts";

const KEY = new Uint8Array(32).fill(7);
const OTHER_KEY = new Uint8Array(32).fill(9);
const ISSUER = "https://api.example.test";
const USER_ID = "0190a000-0000-7000-8000-000000000001";
const JTI = "0190a000-0000-7000-8000-0000000000aa";
const NOW = new Date("2026-01-01T12:00:00.000Z");
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const TTL_SECONDS = ACCESS_TOKEN_TTL_MS / 1000;

const ids: IdGenerator = { next: () => JTI };

function makeTokens(): JoseAccessTokens {
  return new JoseAccessTokens({ signingKey: KEY, issuer: ISSUER, ids });
}

function plusMs(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

/** Claims that would be accepted, so each forged token breaks exactly one thing. */
function goodClaims(): JWTPayload {
  return {
    sub: USER_ID,
    iss: ISSUER,
    aud: ACCESS_TOKEN_AUDIENCE,
    iat: NOW_SECONDS,
    exp: NOW_SECONDS + TTL_SECONDS,
    jti: JTI,
  };
}

async function forge(
  claims: JWTPayload,
  options: { key?: Uint8Array; alg?: string; typ?: string | null } = {},
): Promise<string> {
  const typ = options.typ === undefined ? "at+jwt" : options.typ;
  const header = { alg: options.alg ?? "HS256", kid: "1", ...(typ === null ? {} : { typ }) };
  return new SignJWT(claims).setProtectedHeader(header).sign(options.key ?? KEY);
}

function without(claims: JWTPayload, name: string): JWTPayload {
  return Object.fromEntries(Object.entries(claims).filter(([key]) => key !== name));
}

describe("JoseAccessTokens", () => {
  describe("refuses bad tokens", () => {
    it("rejects a signing key shorter than 32 bytes", () => {
      expect(
        () => new JoseAccessTokens({ signingKey: new Uint8Array(31), issuer: ISSUER, ids }),
      ).toThrow();
    });

    it("refuses a token signed with alg none", async () => {
      const token = new UnsecuredJWT(goodClaims()).encode();
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token signed with another key", async () => {
      const token = await forge(goodClaims(), { key: OTHER_KEY });
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token signed with HS512 even with the right key", async () => {
      const token = await forge(goodClaims(), { alg: "HS512" });
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with the wrong issuer", async () => {
      const token = await forge({ ...goodClaims(), iss: "https://evil.example.test" });
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with the wrong audience", async () => {
      const token = await forge({ ...goodClaims(), aud: "someone-else" });
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with the wrong type header", async () => {
      const token = await forge(goodClaims(), { typ: "JWT" });
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with no type header", async () => {
      const token = await forge(goodClaims(), { typ: null });
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with no sub", async () => {
      const token = await forge(without(goodClaims(), "sub"));
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with an empty sub", async () => {
      const token = await forge({ ...goodClaims(), sub: "" });
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with no jti", async () => {
      const token = await forge(without(goodClaims(), "jti"));
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token with no exp", async () => {
      const token = await forge(without(goodClaims(), "exp"));
      expect(await makeTokens().verify(token, NOW)).toEqual({ status: "invalid" });
    });

    it("refuses a token whose payload was changed after signing", async () => {
      const { token } = await makeTokens().issue({ userId: USER_ID, now: NOW });
      const [header, payload, signature] = token.split(".");
      if (header === undefined || payload === undefined || signature === undefined) {
        throw new Error("token does not have three parts");
      }
      const middle = Math.floor(payload.length / 2);
      const swapped = payload[middle] === "A" ? "B" : "A";
      const changed = `${payload.slice(0, middle)}${swapped}${payload.slice(middle + 1)}`;
      const tampered = `${header}.${changed}.${signature}`;
      expect(await makeTokens().verify(tampered, NOW)).toEqual({ status: "invalid" });
    });

    it.each(["", "abc", "a.b.c"])(
      "refuses the garbage string %j without throwing",
      async (garbage) => {
        expect(await makeTokens().verify(garbage, NOW)).toEqual({ status: "invalid" });
      },
    );
  });

  describe("expiry", () => {
    it("reports expired once past the lifetime and the 5 second tolerance", async () => {
      const { token } = await makeTokens().issue({ userId: USER_ID, now: NOW });
      const later = plusMs(NOW, ACCESS_TOKEN_TTL_MS + 6000);
      expect(await makeTokens().verify(token, later)).toEqual({ status: "expired" });
    });

    it("still accepts a token 4 seconds after expiry (5 second tolerance)", async () => {
      const { token } = await makeTokens().issue({ userId: USER_ID, now: NOW });
      const later = plusMs(NOW, ACCESS_TOKEN_TTL_MS + 4000);
      expect(await makeTokens().verify(token, later)).toEqual({ status: "valid", userId: USER_ID });
    });

    it("does not call a token with a bad signature expired", async () => {
      const token = await forge(goodClaims(), { key: OTHER_KEY });
      const later = plusMs(NOW, ACCESS_TOKEN_TTL_MS + 60_000);
      expect(await makeTokens().verify(token, later)).toEqual({ status: "invalid" });
    });
  });

  describe("issue", () => {
    it("signs with HS256 and puts type at+jwt and key id 1 in the header", async () => {
      const { token } = await makeTokens().issue({ userId: USER_ID, now: NOW });
      expect(decodeProtectedHeader(token)).toEqual({ alg: "HS256", typ: "at+jwt", kid: "1" });
    });

    it("sets sub, iss, aud, iat, exp and jti", async () => {
      const { token } = await makeTokens().issue({ userId: USER_ID, now: NOW });
      expect(decodeJwt(token)).toEqual({
        sub: USER_ID,
        iss: ISSUER,
        aud: ACCESS_TOKEN_AUDIENCE,
        iat: NOW_SECONDS,
        exp: NOW_SECONDS + 900,
        jti: JTI,
      });
    });

    it("uses the audience vetoflux-control-plane", () => {
      expect(ACCESS_TOKEN_AUDIENCE).toBe("vetoflux-control-plane");
    });

    it("reports expiresAt as 15 minutes after now", async () => {
      const issued = await makeTokens().issue({ userId: USER_ID, now: NOW });
      expect(issued.expiresAt).toEqual(plusMs(NOW, ACCESS_TOKEN_TTL_MS));
    });

    it("takes the jti from the id generator each time", async () => {
      let counter = 0;
      const counting: IdGenerator = { next: () => `id-${String(counter++)}` };
      const tokens = new JoseAccessTokens({ signingKey: KEY, issuer: ISSUER, ids: counting });
      const first = await tokens.issue({ userId: USER_ID, now: NOW });
      const second = await tokens.issue({ userId: USER_ID, now: NOW });
      expect(decodeJwt(first.token).jti).toBe("id-0");
      expect(decodeJwt(second.token).jti).toBe("id-1");
    });
  });

  it("accepts a token it issued and returns the user id", async () => {
    const { token } = await makeTokens().issue({ userId: USER_ID, now: NOW });
    expect(await makeTokens().verify(token, NOW)).toEqual({ status: "valid", userId: USER_ID });
  });
});
