import { decodeJwt, decodeProtectedHeader, SignJWT, UnsecuredJWT } from "jose";
import { beforeEach, describe, expect, it } from "vitest";
import { FixedClock } from "../../../../../test/fakes/identity/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import { UserId } from "../../domain/value-objects/user-id.value-object.ts";
import { JoseAccessTokens } from "./jose-access-tokens.ts";

const signingKey = new Uint8Array(32).fill(7);
const otherKey = new Uint8Array(32).fill(9);
const issuer = "https://api.vetoflux.test";
const audience = "vetoflux-control-plane";
const ttlSeconds = 900;
const startTime = new Date("2026-12-08T10:00:00Z");
const userIdText = "0193a5e0-1111-7000-8000-000000000001";
const sessionFamilyId = "0193a5e0-2222-7000-8000-000000000002";

type Claims = Record<string, unknown>;

function validClaims(clock: FixedClock): Claims {
  const iat = Math.floor(clock.now().getTime() / 1000);
  return {
    iss: issuer,
    aud: audience,
    sub: userIdText,
    sid: sessionFamilyId,
    jti: "0193a5e0-3333-7000-8000-000000000003",
    iat,
    exp: iat + ttlSeconds,
    email_verified: true,
  };
}

function forge(
  claims: Claims,
  options: { key?: Uint8Array; alg?: string; typ?: string; kid?: string } = {},
): Promise<string> {
  const header: { alg: string; typ: string; kid?: string } = {
    alg: options.alg ?? "HS256",
    typ: options.typ ?? "at+jwt",
  };
  if (options.kid !== undefined) header.kid = options.kid;
  return new SignJWT(claims).setProtectedHeader(header).sign(options.key ?? signingKey);
}

function withoutClaim(claims: Claims, name: string): Claims {
  return Object.fromEntries(Object.entries(claims).filter(([key]) => key !== name));
}

function base64UrlOf(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

describe("JoseAccessTokens", () => {
  let clock: FixedClock;
  let ids: SequentialIdGenerator;
  let tokens: JoseAccessTokens;

  beforeEach(() => {
    clock = new FixedClock(startTime);
    ids = new SequentialIdGenerator();
    tokens = new JoseAccessTokens({ signingKey, issuer, audience, ttlSeconds }, clock, ids);
  });

  const signInput = (emailVerified = true) => ({
    userId: UserId.create(userIdText),
    sessionFamilyId,
    emailVerified,
  });

  describe("construction", () => {
    it("rejects a signing key shorter than 32 bytes", () => {
      const shortKey = new Uint8Array(31).fill(7);
      expect(
        () =>
          new JoseAccessTokens({ signingKey: shortKey, issuer, audience, ttlSeconds }, clock, ids),
      ).toThrow();
    });

    it("accepts a signing key of exactly 32 bytes", () => {
      expect(
        () => new JoseAccessTokens({ signingKey, issuer, audience, ttlSeconds }, clock, ids),
      ).not.toThrow();
    });
  });

  describe("sign", () => {
    it("writes the header exactly as HS256 with type at+jwt and no kid", async () => {
      const { token } = await tokens.sign(signInput());
      expect(decodeProtectedHeader(token)).toEqual({ alg: "HS256", typ: "at+jwt" });
    });

    it("writes the planned claims with a jti from the id generator", async () => {
      const { token } = await tokens.sign(signInput());
      const iat = Math.floor(startTime.getTime() / 1000);
      expect(decodeJwt(token)).toEqual({
        iss: issuer,
        aud: audience,
        sub: userIdText,
        sid: sessionFamilyId,
        jti: ids.issued[0],
        iat,
        exp: iat + ttlSeconds,
        email_verified: true,
      });
      expect(ids.issued).toHaveLength(1);
    });

    it("gives every token a different jti", async () => {
      const first = decodeJwt((await tokens.sign(signInput())).token);
      const second = decodeJwt((await tokens.sign(signInput())).token);
      expect(first.jti).not.toBe(second.jti);
    });

    it("reports expiresAt as the exp claim", async () => {
      const { expiresAt } = await tokens.sign(signInput());
      const iat = Math.floor(startTime.getTime() / 1000);
      expect(expiresAt).toEqual(new Date((iat + ttlSeconds) * 1000));
    });

    it("writes email_verified false for a restricted session", async () => {
      const { token } = await tokens.sign(signInput(false));
      expect(decodeJwt(token).email_verified).toBe(false);
    });
  });

  describe("verify", () => {
    it("accepts its own token and returns the claims", async () => {
      const { token } = await tokens.sign(signInput(true));
      const result = await tokens.verify(token);
      expect(result.outcome).toBe("valid");
      if (result.outcome !== "valid") return;
      expect(result.claims.userId.value).toBe(userIdText);
      expect(result.claims.sessionFamilyId).toBe(sessionFamilyId);
      expect(result.claims.emailVerified).toBe(true);
    });

    it("returns email_verified false for a restricted session", async () => {
      const { token } = await tokens.sign(signInput(false));
      const result = await tokens.verify(token);
      expect(result.outcome).toBe("valid");
      if (result.outcome !== "valid") return;
      expect(result.claims.emailVerified).toBe(false);
    });

    it("still accepts the token one second before it expires", async () => {
      const { token } = await tokens.sign(signInput());
      clock.advanceSeconds(ttlSeconds - 1);
      expect((await tokens.verify(token)).outcome).toBe("valid");
    });

    it("reports expired at exactly the exp time", async () => {
      const { token } = await tokens.sign(signInput());
      clock.advanceSeconds(ttlSeconds);
      expect(await tokens.verify(token)).toEqual({ outcome: "expired" });
    });

    it("reports expired after the exp time", async () => {
      const { token } = await tokens.sign(signInput());
      clock.advanceSeconds(ttlSeconds + 3600);
      expect(await tokens.verify(token)).toEqual({ outcome: "expired" });
    });

    it("rejects a token signed with another key", async () => {
      const token = await forge(validClaims(clock), { key: otherKey });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a token whose payload was changed after signing", async () => {
      const { token } = await tokens.sign(signInput(false));
      const parts = token.split(".");
      parts[1] = base64UrlOf({ ...decodeJwt(token), email_verified: true });
      const tampered = parts.join(".");
      expect(await tokens.verify(tampered)).toEqual({ outcome: "invalid" });
    });

    it("rejects an unsigned token with alg none", async () => {
      const token = new UnsecuredJWT(validClaims(clock)).encode();
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a token signed with HS512 even with the right key", async () => {
      const token = await forge(validClaims(clock), { alg: "HS512" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a token whose type is JWT instead of at+jwt", async () => {
      const token = await forge(validClaims(clock), { typ: "JWT" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a token from another issuer", async () => {
      const token = await forge({ ...validClaims(clock), iss: "https://evil.test" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a token for another audience", async () => {
      const token = await forge({ ...validClaims(clock), aud: "someone-else" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it.each(["sub", "sid", "jti", "iat", "exp", "email_verified"])(
      "rejects a correctly signed token with no %s claim",
      async (name) => {
        const token = await forge(withoutClaim(validClaims(clock), name));
        expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
      },
    );

    it("rejects email_verified given as the string true", async () => {
      const token = await forge({ ...validClaims(clock), email_verified: "true" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects email_verified given as the number 1", async () => {
      const token = await forge({ ...validClaims(clock), email_verified: 1 });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a sub that is not a UUID", async () => {
      const token = await forge({ ...validClaims(clock), sub: "not-a-uuid" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a sid that is not a string", async () => {
      const token = await forge({ ...validClaims(clock), sid: 12345 });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("rejects a sid that is not a UUID", async () => {
      const token = await forge({ ...validClaims(clock), sid: "not-a-uuid" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it.each([
      ["an empty string", ""],
      ["a string that only looks like a JWT", "not.a.jwt"],
      ["random garbage", "k9$%^&*(){}[]<>?|~ garbage \u0000￿"],
    ])("rejects %s without throwing", async (_label, token) => {
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });

    it("checks the signature before the expiry, so an expired forged token is invalid", async () => {
      const forged = await forge(validClaims(clock), { key: otherKey });
      clock.advanceSeconds(ttlSeconds + 60);
      expect(await tokens.verify(forged)).toEqual({ outcome: "invalid" });
    });

    it("ignores the kid header and verifies only against the configured key", async () => {
      const token = await forge(validClaims(clock), { key: otherKey, kid: "other-key" });
      expect(await tokens.verify(token)).toEqual({ outcome: "invalid" });
    });
  });
});
