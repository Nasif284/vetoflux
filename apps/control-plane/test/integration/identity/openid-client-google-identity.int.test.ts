import { isDomainError } from "@vetoflux/errors";
import { generateKeyPair } from "jose";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GoogleCodeExchange } from "../../../src/modules/identity/application/ports/services/google-identity.port.ts";
import {
  GOOGLE_TIMEOUT_SECONDS,
  OpenIdClientGoogleIdentity,
} from "../../../src/modules/identity/infrastructure/openid/openid-client-google-identity.ts";
import {
  DEFAULT_EMAIL,
  DEFAULT_NONCE,
  DEFAULT_SUBJECT,
  FakeOidcIssuer,
  type NextTokenResponse,
} from "./fake-oidc-issuer.ts";

const CLIENT_ID = "test-client-id.apps.example.test";
const CLIENT_SECRET = "test-client-secret-value-9f3a";
const REDIRECT_URI = "http://localhost:3000/auth/google/callback";
const CODE = "authorization-code-from-google";
const CODE_VERIFIER = "pkce-verifier-that-never-leaves-our-side-0123456789";
const CODE_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const STATE = "state-value-abc";
const SECONDS_PER_HOUR = 3600;

describe("OpenIdClientGoogleIdentity", () => {
  let issuer: FakeOidcIssuer;
  let google: OpenIdClientGoogleIdentity;

  function newAdapter(issuerUrl: URL): OpenIdClientGoogleIdentity {
    return new OpenIdClientGoogleIdentity({
      issuer: issuerUrl,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
    });
  }

  function exchange(next: NextTokenResponse = {}): Promise<GoogleCodeExchange> {
    issuer.setNextToken(next);
    return google.exchangeCode({ code: CODE, codeVerifier: CODE_VERIFIER, nonce: DEFAULT_NONCE });
  }

  async function expectRejected(next: NextTokenResponse): Promise<void> {
    await expect(exchange(next)).resolves.toEqual({ outcome: "rejected" });
  }

  async function expectDependencyUnavailable(call: Promise<unknown>): Promise<unknown> {
    const error: unknown = await call.then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(isDomainError(error)).toBe(true);
    expect(isDomainError(error) && error.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
    return error;
  }

  function nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }

  beforeEach(async () => {
    issuer = await FakeOidcIssuer.start({ clientId: CLIENT_ID });
    google = newAdapter(issuer.url);
  });

  afterEach(async () => {
    await issuer.close();
  });

  describe("authorizationUrl", () => {
    it("points at the issuer's authorization endpoint with every PKCE and OIDC parameter", async () => {
      const url = new URL(
        await google.authorizationUrl({
          state: STATE,
          nonce: DEFAULT_NONCE,
          codeChallenge: CODE_CHALLENGE,
        }),
      );

      expect(`${url.origin}${url.pathname}`).toBe(issuer.authorizationEndpoint);
      expect(url.searchParams.get("client_id")).toBe(CLIENT_ID);
      expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual([
        "email",
        "openid",
        "profile",
      ]);
      expect(url.searchParams.get("state")).toBe(STATE);
      expect(url.searchParams.get("nonce")).toBe(DEFAULT_NONCE);
      expect(url.searchParams.get("code_challenge")).toBe(CODE_CHALLENGE);
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    });

    it("does not put the client secret or a code verifier into the URL", async () => {
      const href = await google.authorizationUrl({
        state: STATE,
        nonce: DEFAULT_NONCE,
        codeChallenge: CODE_CHALLENGE,
      });

      expect(href).not.toContain(CLIENT_SECRET);
      expect(href).not.toContain(CODE_VERIFIER);
      expect(new URL(href).searchParams.has("code_verifier")).toBe(false);
      expect(new URL(href).searchParams.has("client_secret")).toBe(false);
    });
  });

  describe("discovery", () => {
    it("fetches the discovery document once across two calls", async () => {
      const params = { state: STATE, nonce: DEFAULT_NONCE, codeChallenge: CODE_CHALLENGE };

      await google.authorizationUrl(params);
      await google.authorizationUrl(params);

      expect(issuer.discoveryHits).toBe(1);
    });

    it("does not cache a failed discovery: the next call tries again and succeeds", async () => {
      const params = { state: STATE, nonce: DEFAULT_NONCE, codeChallenge: CODE_CHALLENGE };
      issuer.failNextDiscovery();

      await expectDependencyUnavailable(google.authorizationUrl(params));
      const href = await google.authorizationUrl(params);

      expect(href).toContain(issuer.authorizationEndpoint);
      expect(issuer.discoveryHits).toBe(2);
    });
  });

  describe("exchangeCode: verified", () => {
    it("returns the verified profile from the ID token", async () => {
      await expect(exchange()).resolves.toEqual({
        outcome: "verified",
        profile: {
          subject: DEFAULT_SUBJECT,
          email: DEFAULT_EMAIL,
          emailVerified: true,
          name: "Alice Example",
        },
      });
    });

    it("sends the code, PKCE verifier, redirect URI and client authentication to the token endpoint", async () => {
      await exchange();

      expect(issuer.tokenRequests).toHaveLength(1);
      const request = issuer.tokenRequests[0];
      expect(request?.form["grant_type"]).toBe("authorization_code");
      expect(request?.form["code"]).toBe(CODE);
      expect(request?.form["code_verifier"]).toBe(CODE_VERIFIER);
      expect(request?.form["redirect_uri"]).toBe(REDIRECT_URI);

      // Either client authentication style is fine: Basic header or secret in the form.
      const expectedBasic = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`;
      const usesBasic = request?.authorization === expectedBasic;
      const usesForm =
        request?.form["client_id"] === CLIENT_ID && request.form["client_secret"] === CLIENT_SECRET;
      expect(usesBasic || usesForm).toBe(true);
    });

    it("maps a missing name claim to null", async () => {
      const result = await exchange({ claims: { name: undefined } });

      expect(result).toMatchObject({ outcome: "verified", profile: { name: null } });
    });

    it("maps an empty name claim to null", async () => {
      const result = await exchange({ claims: { name: "" } });

      expect(result).toMatchObject({ outcome: "verified", profile: { name: null } });
    });

    it("maps a non-string name claim to null", async () => {
      const result = await exchange({ claims: { name: 42 } });

      expect(result).toMatchObject({ outcome: "verified", profile: { name: null } });
    });

    it("reports email_verified false as false", async () => {
      const result = await exchange({ claims: { email_verified: false } });

      expect(result).toMatchObject({ outcome: "verified", profile: { emailVerified: false } });
    });

    it("reports a missing email_verified claim as false", async () => {
      const result = await exchange({ claims: { email_verified: undefined } });

      expect(result).toMatchObject({ outcome: "verified", profile: { emailVerified: false } });
    });

    // Security: only the JSON boolean true counts as verified; a string is not trusted.
    it('reports email_verified "true" (a string) as false', async () => {
      const result = await exchange({ claims: { email_verified: "true" } });

      expect(result).toMatchObject({ outcome: "verified", profile: { emailVerified: false } });
    });

    it("rejects an ID token without an email claim", async () => {
      await expectRejected({ claims: { email: undefined } });
    });

    it("rejects an ID token whose email claim is not a string", async () => {
      await expectRejected({ claims: { email: 12345 } });
    });
  });

  describe("exchangeCode: rejected", () => {
    it("rejects when the token endpoint answers 400 invalid_grant", async () => {
      await expectRejected({ status: 400, body: JSON.stringify({ error: "invalid_grant" }) });
    });

    it("rejects an ID token signed with another key", async () => {
      const { privateKey } = await generateKeyPair("RS256");

      await expectRejected({ signingKey: privateKey });
    });

    it("rejects an ID token for another audience", async () => {
      await expectRejected({ claims: { aud: "some-other-client-id" } });
    });

    it("rejects an ID token from another issuer", async () => {
      await expectRejected({ claims: { iss: "https://evil.example" } });
    });

    it("rejects an expired ID token", async () => {
      const now = nowSeconds();

      await expectRejected({
        claims: { iat: now - 2 * SECONDS_PER_HOUR, exp: now - SECONDS_PER_HOUR },
      });
    });

    it("rejects an ID token whose nonce does not match", async () => {
      await expectRejected({ claims: { nonce: "a-different-nonce" } });
    });

    it("rejects an ID token with no nonce", async () => {
      await expectRejected({ claims: { nonce: undefined } });
    });

    it("rejects an unsigned ID token (alg none)", async () => {
      await expectRejected({ unsigned: true });
    });

    it("rejects a token response without an id_token", async () => {
      await expectRejected({ omitIdToken: true });
    });
  });

  describe("exchangeCode: Google unavailable", () => {
    it("throws VF_DEPENDENCY_UNAVAILABLE when the issuer cannot be reached", async () => {
      const unreachable = newAdapter(await FakeOidcIssuer.closedPortUrl());

      await expectDependencyUnavailable(
        unreachable.exchangeCode({ code: CODE, codeVerifier: CODE_VERIFIER, nonce: DEFAULT_NONCE }),
      );
    });

    it("throws VF_DEPENDENCY_UNAVAILABLE when authorizationUrl cannot reach the issuer", async () => {
      const unreachable = newAdapter(await FakeOidcIssuer.closedPortUrl());

      await expectDependencyUnavailable(
        unreachable.authorizationUrl({
          state: STATE,
          nonce: DEFAULT_NONCE,
          codeChallenge: CODE_CHALLENGE,
        }),
      );
    });

    it("throws VF_DEPENDENCY_UNAVAILABLE when the token endpoint does not answer in time", async () => {
      const started = Date.now();
      const slowMs = (GOOGLE_TIMEOUT_SECONDS + 3) * 1000;

      await expectDependencyUnavailable(exchange({ delayMs: slowMs }));

      const elapsedMs = Date.now() - started;
      expect(elapsedMs).toBeGreaterThanOrEqual((GOOGLE_TIMEOUT_SECONDS - 0.5) * 1000);
      expect(elapsedMs).toBeLessThan(slowMs - 500);
    });

    it("throws VF_DEPENDENCY_UNAVAILABLE when the token endpoint answers 5xx", async () => {
      await expectDependencyUnavailable(exchange({ status: 503, body: "upstream down" }));
    });

    it("throws VF_DEPENDENCY_UNAVAILABLE when the key set endpoint is down", async () => {
      issuer.setJwksDown(true);

      await expectDependencyUnavailable(exchange());
    });
  });

  describe("error messages", () => {
    function messagesOf(error: unknown): string {
      const messages: string[] = [];
      const seen = new Set<unknown>();
      const pending: unknown[] = [error];
      while (pending.length > 0) {
        const current = pending.pop();
        if (seen.has(current)) continue;
        seen.add(current);
        if (current instanceof Error) {
          messages.push(current.message);
          pending.push(current.cause);
          if (current instanceof AggregateError) pending.push(...(current.errors as unknown[]));
        } else if (typeof current === "string") {
          messages.push(current);
        }
      }
      return messages.join("\n");
    }

    function expectNoSecrets(error: unknown, idToken: string | undefined): void {
      const text = messagesOf(error);
      expect(text).not.toContain(CODE);
      expect(text).not.toContain(CODE_VERIFIER);
      expect(text).not.toContain(CLIENT_SECRET);
      if (idToken !== undefined) expect(text).not.toContain(idToken);
    }

    it("does not leak the code, verifier or client secret when the token endpoint fails", async () => {
      // The upstream body echoes the secrets, as a careless provider might.
      const echo = `bad request ${CODE} ${CODE_VERIFIER} ${CLIENT_SECRET}`;

      const error = await expectDependencyUnavailable(exchange({ status: 502, body: echo }));

      expectNoSecrets(error, undefined);
    });

    it("does not leak the ID token when the key set endpoint is down", async () => {
      issuer.setJwksDown(true);

      const error = await expectDependencyUnavailable(exchange());

      expect(issuer.lastIdToken).toBeDefined();
      expectNoSecrets(error, issuer.lastIdToken);
    });

    it("does not leak secrets when the issuer is unreachable", async () => {
      const unreachable = newAdapter(await FakeOidcIssuer.closedPortUrl());

      const error = await expectDependencyUnavailable(
        unreachable.exchangeCode({ code: CODE, codeVerifier: CODE_VERIFIER, nonce: DEFAULT_NONCE }),
      );

      expectNoSecrets(error, undefined);
    });
  });

  describe("constructor", () => {
    const base = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUri: REDIRECT_URI };

    it("refuses a plain http issuer on a public host", () => {
      expect(
        () => new OpenIdClientGoogleIdentity({ ...base, issuer: new URL("http://example.com") }),
      ).toThrow();
    });

    it("accepts the https Google issuer without touching the network", () => {
      expect(
        () =>
          new OpenIdClientGoogleIdentity({
            ...base,
            issuer: new URL("https://accounts.google.com"),
          }),
      ).not.toThrow();
    });

    it("accepts plain http on 127.0.0.1", () => {
      expect(
        () => new OpenIdClientGoogleIdentity({ ...base, issuer: new URL("http://127.0.0.1:4010") }),
      ).not.toThrow();
    });

    it("accepts plain http on localhost", () => {
      expect(
        () => new OpenIdClientGoogleIdentity({ ...base, issuer: new URL("http://localhost:4010") }),
      ).not.toThrow();
    });
  });
});
