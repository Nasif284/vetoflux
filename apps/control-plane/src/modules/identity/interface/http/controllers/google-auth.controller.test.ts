import fastifyCookie from "@fastify/cookie";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeGoogleIdentity } from "../../../../../../test/fakes/identity/services/fake-google-identity.ts";
import { FakeOAuthStateSealer } from "../../../../../../test/fakes/identity/services/fake-oauth-state-sealer.ts";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakePkceGenerator } from "../../../../../../test/fakes/identity/services/fake-pkce-generator.ts";
import { FakeSecretComparer } from "../../../../../../test/fakes/identity/services/fake-secret-comparer.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { IS_PUBLIC_KEY } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { CompleteGoogleSignInUseCase } from "../../../application/use-cases/complete-google-sign-in.use-case.ts";
import { COMPLETE_GOOGLE_SIGN_IN } from "../../../application/ports/use-cases/complete-google-sign-in.use-case.port.ts";
import { IssueSessionUseCase } from "../../../application/use-cases/issue-session.use-case.ts";
import { StartGoogleSignInUseCase } from "../../../application/use-cases/start-google-sign-in.use-case.ts";
import { START_GOOGLE_SIGN_IN } from "../../../application/ports/use-cases/start-google-sign-in.use-case.port.ts";
import { OAUTH_STATE_COOKIE_NAME, OAUTH_STATE_COOKIE_PATH } from "../cookies/oauth-state.cookie.ts";
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from "../cookies/refresh-token.cookie.ts";
import { GOOGLE_HTTP_OPTIONS, GoogleAuthController } from "./google-auth.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const FOURTEEN_DAYS_IN_SECONDS = 1_209_600;
const TEN_MINUTES_IN_SECONDS = 600;
const GOOGLE_CODE = "google-code-1";

type LightMyRequestResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

interface ParsedCookie {
  name: string;
  value: string;
  attributes: Map<string, string>;
}

function parseSetCookie(header: string): ParsedCookie {
  const [pair = "", ...attributeParts] = header.split(";").map((part) => part.trim());
  const separator = pair.indexOf("=");
  const attributes = new Map<string, string>();
  for (const part of attributeParts) {
    const at = part.indexOf("=");
    const key = (at === -1 ? part : part.slice(0, at)).toLowerCase();
    attributes.set(key, at === -1 ? "" : part.slice(at + 1));
  }
  return { name: pair.slice(0, separator), value: pair.slice(separator + 1), attributes };
}

function setCookies(response: LightMyRequestResponse): ParsedCookie[] {
  const header = response.headers["set-cookie"];
  if (header === undefined) {
    return [];
  }
  return (Array.isArray(header) ? header : [header]).map(parseSetCookie);
}

function cookieNamed(response: LightMyRequestResponse, name: string): ParsedCookie | undefined {
  return setCookies(response).find((cookie) => cookie.name === name);
}

function expectStateCookieCleared(response: LightMyRequestResponse): void {
  const cookie = cookieNamed(response, OAUTH_STATE_COOKIE_NAME);
  expect(cookie).toBeDefined();
  expect(cookie?.attributes.get("path")).toBe(OAUTH_STATE_COOKIE_PATH);
  const maxAge = cookie?.attributes.get("max-age");
  const expires = cookie?.attributes.get("expires");
  const expiredByMaxAge = maxAge === "0";
  const expiredByDate = expires !== undefined && new Date(expires).getTime() < T0.getTime();
  expect(expiredByMaxAge || expiredByDate).toBe(true);
}

function loginRedirect(code: string): string {
  return `${DASHBOARD_ORIGIN}/login?error=${code}`;
}

async function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: 900 });
  const ids = new SequentialIdGenerator();
  const lookup = new InMemoryIdentityLookupRepository(store);
  const google = new FakeGoogleIdentity();
  const pkce = new FakePkceGenerator();
  const sealer = new FakeOAuthStateSealer();
  const comparer = new FakeSecretComparer();
  const issueSession = new IssueSessionUseCase({ tokens, accessTokens, ids, clock });
  const startGoogleSignIn = new StartGoogleSignInUseCase({ google, pkce, sealer, tokens, clock });
  const completeGoogleSignIn = new CompleteGoogleSignInUseCase({
    sealer,
    comparer,
    google,
    lookup,
    transaction,
    ids,
    clock,
    issueSession,
  });

  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: {
      write(): void {
        // Discard log lines: these tests check responses, not logs.
      },
    },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [GoogleAuthController],
    providers: [
      { provide: START_GOOGLE_SIGN_IN, useValue: startGoogleSignIn },
      { provide: COMPLETE_GOOGLE_SIGN_IN, useValue: completeGoogleSignIn },
      { provide: GOOGLE_HTTP_OPTIONS, useValue: { dashboardOrigin: DASHBOARD_ORIGIN } },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
      { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.register(fastifyCookie);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;

  function start(returnTo?: string): Promise<LightMyRequestResponse> {
    const query =
      returnTo === undefined ? "" : `?${new URLSearchParams({ return_to: returnTo }).toString()}`;
    return created.inject({ method: "GET", url: `/auth/google/start${query}` });
  }

  function get(url: string): Promise<LightMyRequestResponse> {
    return created.inject({ method: "GET", url });
  }

  function callback(
    query: Record<string, string>,
    options: { stateCookie?: string; userAgent?: string; remoteAddress?: string } = {},
  ): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = {};
    if (options.stateCookie !== undefined) {
      headers["cookie"] = `${OAUTH_STATE_COOKIE_NAME}=${options.stateCookie}`;
    }
    if (options.userAgent !== undefined) {
      headers["user-agent"] = options.userAgent;
    }
    return created.inject({
      method: "GET",
      url: `/auth/google/callback?${new URLSearchParams(query).toString()}`,
      headers,
      remoteAddress: options.remoteAddress,
    });
  }

  function googleSays(emailVerified = true): void {
    google.answerWith({
      outcome: "verified",
      profile: {
        subject: "google-subject-1",
        email: "grace@example.com",
        emailVerified,
        name: "Grace Hopper",
      },
    });
  }

  /** Runs the start route and returns what a browser would send back to the callback. */
  async function startFlow(returnTo = "/w/abc"): Promise<{ stateCookie: string; state: string }> {
    const response = await start(returnTo);
    expect(response.statusCode).toBe(302);
    const stateCookie = cookieNamed(response, OAUTH_STATE_COOKIE_NAME)?.value;
    const location = response.headers["location"];
    if (stateCookie === undefined || typeof location !== "string") {
      throw new Error("start gave no state cookie or Location");
    }
    const state = new URL(location).searchParams.get("state");
    if (state === null) {
      throw new Error("the authorization URL has no state");
    }
    return { stateCookie, state };
  }

  function expectRefusal(response: LightMyRequestResponse, code: string): void {
    expect(response.statusCode).toBe(302);
    expect(response.headers["location"]).toBe(loginRedirect(code));
    expectStateCookieCleared(response);
    expect(cookieNamed(response, REFRESH_COOKIE_NAME)).toBeUndefined();
    expect(store.users.size).toBe(0);
    expect(store.refreshTokens.size).toBe(0);
  }

  return {
    store,
    tokens,
    google,
    sealer,
    start,
    get,
    callback,
    googleSays,
    startFlow,
    expectRefusal,
  };
}

function errorOf(response: { json(): unknown }): Record<string, unknown> {
  const body: unknown = response.json();
  const error: unknown =
    typeof body === "object" && body !== null
      ? Object.getOwnPropertyDescriptor(body, "error")?.value
      : undefined;
  if (typeof error !== "object" || error === null) {
    throw new Error("expected an error object");
  }
  return Object.fromEntries(Object.entries(error));
}

describe("GoogleAuthController start", () => {
  it("answers 302 to the authorization URL from the use case", async () => {
    const { start, google } = await setup();

    const response = await start("/w/abc");

    expect(response.statusCode).toBe(302);
    const [request] = google.authorizationRequests;
    expect(request).toBeDefined();
    const expected = `https://accounts.google.test/auth?${new URLSearchParams({
      state: request?.state ?? "",
      nonce: request?.nonce ?? "",
      code_challenge: request?.codeChallenge ?? "",
    }).toString()}`;
    expect(response.headers["location"]).toBe(expected);
  });

  it("sets the state cookie to the sealed state with the Q9 attributes", async () => {
    const { start, sealer } = await setup();

    const response = await start("/w/abc");

    const cookie = cookieNamed(response, OAUTH_STATE_COOKIE_NAME);
    expect(cookie?.name).toBe("__Secure-vf_oauth");
    expect(cookie?.value).toBe("sealed-state-1");
    expect(sealer.sealedStates).toHaveLength(1);
    expect(cookie?.attributes.get("path")).toBe("/api/v1/auth/google");
    expect(cookie?.attributes.get("max-age")).toBe(String(TEN_MINUTES_IN_SECONDS));
    expect(cookie?.attributes.has("httponly")).toBe(true);
    expect(cookie?.attributes.has("secure")).toBe(true);
    expect(cookie?.attributes.get("samesite")?.toLowerCase()).toBe("lax");
    // Security: no Domain attribute, so the cookie is host-only.
    expect(cookie?.attributes.has("domain")).toBe(false);
  });

  it("seals the requested return_to", async () => {
    const { start, sealer } = await setup();

    await start("/w/abc?tab=agents");

    expect(sealer.sealedStates[0]?.returnTo).toBe("/w/abc?tab=agents");
  });

  it("works without return_to and seals '/'", async () => {
    const { start, sealer } = await setup();

    const response = await start();

    expect(response.statusCode).toBe(302);
    expect(cookieNamed(response, OAUTH_STATE_COOKIE_NAME)).toBeDefined();
    expect(sealer.sealedStates[0]?.returnTo).toBe("/");
  });

  it.each(["//evil.com", "https://evil.com", "/\\evil.com"])(
    "refuses return_to=%s with 400 VF_VALIDATION_FAILED and sets no cookie",
    async (returnTo) => {
      const { start, google, sealer } = await setup();

      const response = await start(returnTo);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(response.headers["location"]).toBeUndefined();
      expect(sealer.sealedStates).toEqual([]);
      expect(google.authorizationRequests).toEqual([]);
    },
  );

  it("refuses an unknown query parameter with 400 VF_VALIDATION_FAILED", async () => {
    const { get } = await setup();

    const response = await get("/auth/google/start?return_to=%2F&evil=1");

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.headers["set-cookie"]).toBeUndefined();
  });
});

describe("GoogleAuthController callback success", () => {
  it("redirects to the dashboard at the sealed return path", async () => {
    const { startFlow, callback, googleSays } = await setup();
    const { stateCookie, state } = await startFlow("/w/abc");
    googleSays();

    const response = await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    expect(response.statusCode).toBe(302);
    expect(response.headers["location"]).toBe(`${DASHBOARD_ORIGIN}/w/abc`);
  });

  it("sets the refresh cookie with the Q6 attributes and clears the state cookie", async () => {
    const { startFlow, callback, googleSays, tokens } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays();

    const response = await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    const refresh = cookieNamed(response, REFRESH_COOKIE_NAME);
    expect(refresh?.name).toBe("__Secure-vf_rt");
    expect(refresh?.value).toBe(tokens.issued.at(-1)?.value);
    expect(refresh?.attributes.get("path")).toBe(REFRESH_COOKIE_PATH);
    expect(refresh?.attributes.get("max-age")).toBe(String(FOURTEEN_DAYS_IN_SECONDS));
    expect(refresh?.attributes.has("httponly")).toBe(true);
    expect(refresh?.attributes.has("secure")).toBe(true);
    expect(refresh?.attributes.get("samesite")?.toLowerCase()).toBe("strict");
    expect(refresh?.attributes.has("domain")).toBe(false);
    expectStateCookieCleared(response);
  });

  it("puts no token, code or state in the Location URL or the body", async () => {
    const { startFlow, callback, googleSays } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays();

    const response = await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    const refreshValue = cookieNamed(response, REFRESH_COOKIE_NAME)?.value ?? "";
    expect(refreshValue).not.toBe("");
    const location = String(response.headers["location"]);
    for (const secret of [refreshValue, "access-token", GOOGLE_CODE, state, stateCookie]) {
      expect(location).not.toContain(secret);
    }
    expect(new URL(location).search).toBe("");
    expect(response.body).not.toContain("access-token");
    expect(response.body).not.toContain(refreshValue);
  });

  it("sends Google the code from the query and the verifier from the cookie", async () => {
    const { startFlow, callback, googleSays, google } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays();

    await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    expect(google.exchangeRequests).toEqual([
      { code: GOOGLE_CODE, codeVerifier: "pkce-verifier-1", nonce: "opaque-token-2" },
    ]);
  });

  it("accepts the extra parameters Google adds to a real callback", async () => {
    const { startFlow, callback, googleSays, store } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays();

    const response = await callback(
      {
        code: GOOGLE_CODE,
        state,
        scope: "openid email profile",
        authuser: "0",
        prompt: "consent",
        hd: "example.com",
        iss: "https://accounts.google.com",
      },
      { stateCookie },
    );

    expect(response.statusCode).toBe(302);
    expect(response.headers["location"]).toBe(`${DASHBOARD_ORIGIN}/w/abc`);
    expect(store.refreshTokens.size).toBe(1);
  });

  it("stores the client's ip and user-agent on the new refresh token row", async () => {
    const { startFlow, callback, googleSays, store } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays();

    await callback(
      { code: GOOGLE_CODE, state },
      { stateCookie, userAgent: "Mozilla/5.0 (test)", remoteAddress: "203.0.113.9" },
    );

    const [row] = [...store.refreshTokens.values()];
    expect(row?.ip).toBe("203.0.113.9");
    expect(row?.userAgent).toBe("Mozilla/5.0 (test)");
  });
});

describe("GoogleAuthController callback refusals", () => {
  it("without the state cookie redirects to /login?error=VF_OAUTH_STATE_INVALID", async () => {
    const { startFlow, callback, googleSays, expectRefusal, google } = await setup();
    const { state } = await startFlow();
    googleSays();

    const response = await callback({ code: GOOGLE_CODE, state });

    expectRefusal(response, "VF_OAUTH_STATE_INVALID");
    expect(google.exchangeRequests).toEqual([]);
  });

  it("with a state that differs from the cookie's redirects with VF_OAUTH_STATE_INVALID", async () => {
    const { startFlow, callback, googleSays, expectRefusal, google } = await setup();
    const { stateCookie } = await startFlow();
    googleSays();

    const response = await callback({ code: GOOGLE_CODE, state: "another-state" }, { stateCookie });

    expectRefusal(response, "VF_OAUTH_STATE_INVALID");
    expect(google.exchangeRequests).toEqual([]);
  });

  it("with a state cookie that cannot be opened redirects with VF_OAUTH_STATE_INVALID", async () => {
    const { callback, googleSays, expectRefusal, google } = await setup();
    googleSays();

    const response = await callback(
      { code: GOOGLE_CODE, state: "opaque-token-1" },
      { stateCookie: "tampered" },
    );

    expectRefusal(response, "VF_OAUTH_STATE_INVALID");
    expect(google.exchangeRequests).toEqual([]);
  });

  it("with no code in the query redirects with VF_OAUTH_STATE_INVALID", async () => {
    const { startFlow, callback, googleSays, expectRefusal, google } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays();

    const response = await callback({ state }, { stateCookie });

    expectRefusal(response, "VF_OAUTH_STATE_INVALID");
    expect(google.exchangeRequests).toEqual([]);
  });

  it("with no state in the query redirects with VF_OAUTH_STATE_INVALID", async () => {
    const { startFlow, callback, googleSays, expectRefusal, google } = await setup();
    const { stateCookie } = await startFlow();
    googleSays();

    const response = await callback({ code: GOOGLE_CODE }, { stateCookie });

    expectRefusal(response, "VF_OAUTH_STATE_INVALID");
    expect(google.exchangeRequests).toEqual([]);
  });

  it("when Google sends error=access_denied and no code redirects with VF_OAUTH_STATE_INVALID", async () => {
    const { startFlow, callback, googleSays, expectRefusal, google } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays();

    const response = await callback(
      { error: "access_denied", error_description: "The user said no", state },
      { stateCookie },
    );

    expectRefusal(response, "VF_OAUTH_STATE_INVALID");
    expect(google.exchangeRequests).toEqual([]);
  });

  it("when Google rejects the code redirects with VF_OAUTH_STATE_INVALID", async () => {
    const { startFlow, callback, expectRefusal, google } = await setup();
    const { stateCookie, state } = await startFlow();
    google.answerWith({ outcome: "rejected" });

    const response = await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    expectRefusal(response, "VF_OAUTH_STATE_INVALID");
  });

  it("when Google says the email is unverified redirects with VF_OAUTH_EMAIL_UNVERIFIED", async () => {
    const { startFlow, callback, googleSays, expectRefusal } = await setup();
    const { stateCookie, state } = await startFlow();
    googleSays(false);

    const response = await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    expectRefusal(response, "VF_OAUTH_EMAIL_UNVERIFIED");
  });

  it("when Google is unreachable redirects with VF_DEPENDENCY_UNAVAILABLE", async () => {
    const { startFlow, callback, expectRefusal, google } = await setup();
    const { stateCookie, state } = await startFlow();
    google.failWith(new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Google is unreachable."));

    const response = await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    expectRefusal(response, "VF_DEPENDENCY_UNAVAILABLE");
  });

  it("puts only the error code in the redirect, never a message or Google's text", async () => {
    const { startFlow, callback, google } = await setup();
    const { stateCookie, state } = await startFlow();
    google.failWith(new DomainError("VF_DEPENDENCY_UNAVAILABLE", "Google is unreachable."));

    const response = await callback(
      { code: GOOGLE_CODE, state, error_description: "leaky text" },
      { stateCookie },
    );

    const location = String(response.headers["location"]);
    expect(location).not.toContain("unreachable");
    expect(location).not.toContain("leaky");
    expect([...new URL(location).searchParams.keys()]).toEqual(["error"]);
  });

  it("does not redirect an unexpected error: it answers 500 and still clears the state cookie", async () => {
    const { startFlow, callback, google, store } = await setup();
    const { stateCookie, state } = await startFlow();
    google.failWith(new Error("boom"));

    const response = await callback({ code: GOOGLE_CODE, state }, { stateCookie });

    expect(response.statusCode).toBe(500);
    expect(response.headers["location"]).toBeUndefined();
    expect(response.body).not.toContain("boom");
    expectStateCookieCleared(response);
    expect(cookieNamed(response, REFRESH_COOKIE_NAME)).toBeUndefined();
    expect(store.refreshTokens.size).toBe(0);
  });
});

describe("GoogleAuthController metadata", () => {
  it("is public, so the authentication guard lets both routes through", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, GoogleAuthController)).toBe(true);
  });
});
