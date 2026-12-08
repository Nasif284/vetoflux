import fastifyCookie from "@fastify/cookie";
import { APP_FILTER } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FakePasswordHasher } from "../../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FixedClock } from "../../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import { IS_PUBLIC_KEY } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import { RefreshSession } from "../../../application/use-cases/refresh-session.use-case.ts";
import { IssueSession } from "../../../application/use-cases/issue-session.use-case.ts";
import { SignInWithPassword } from "../../../application/use-cases/sign-in-with-password.use-case.ts";
import { SignOut } from "../../../application/use-cases/sign-out.use-case.ts";
import { SignUpWithPassword } from "../../../application/use-cases/sign-up-with-password.use-case.ts";
import { User } from "../../../domain/entities/user.entity.ts";
import { LockoutPolicy } from "../../../domain/services/lockout-policy.ts";
import { DisplayName } from "../../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from "../cookies/refresh-token.cookie.ts";
import { AUTH_HTTP_OPTIONS, AuthController } from "./auth.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const PASSWORD = "correct horse battery";
const SIGN_UP_BODY = {
  email: "ada@example.com",
  password: PASSWORD,
  display_name: "Ada Lovelace",
};
const FOURTEEN_DAYS_IN_SECONDS = 1_209_600;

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

function refreshCookieOf(response: LightMyRequestResponse): ParsedCookie | undefined {
  return setCookies(response).find((cookie) => cookie.name === REFRESH_COOKIE_NAME);
}

function expectRefreshCookieCleared(response: LightMyRequestResponse): void {
  const cookie = refreshCookieOf(response);
  expect(cookie).toBeDefined();
  expect(cookie?.attributes.get("path")).toBe(REFRESH_COOKIE_PATH);
  const maxAge = cookie?.attributes.get("max-age");
  const expires = cookie?.attributes.get("expires");
  const expiredByMaxAge = maxAge === "0";
  const expiredByDate = expires !== undefined && new Date(expires).getTime() < T0.getTime();
  expect(expiredByMaxAge || expiredByDate).toBe(true);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(response.json());
}

function bodyWithoutRequestId(response: LightMyRequestResponse): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(bodyOf(response)).filter(([key]) => key !== "request_id"),
  );
}

async function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: 900 });
  const ids = new SequentialIdGenerator();
  const passwords = new FakePasswordHasher();
  const lookup = new InMemoryIdentityLookupRepository(store);
  const issueSession = new IssueSession({ tokens, accessTokens, ids, clock });
  const signUp = new SignUpWithPassword({
    lookup,
    transaction,
    passwords,
    tokens,
    ids,
    clock,
    issueSession,
    settings: { dashboardOrigin: DASHBOARD_ORIGIN, verifyEmailPath: "/verify-email" },
  });
  const signIn = new SignInWithPassword({
    lookup,
    transaction,
    passwords,
    clock,
    lockout: new LockoutPolicy(),
    issueSession,
  });
  const refreshSession = new RefreshSession({
    lookup,
    transaction,
    tokens,
    accessTokens,
    ids,
    clock,
  });
  const signOut = new SignOut({ lookup, transaction, tokens, clock });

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
    controllers: [AuthController],
    providers: [
      { provide: SignUpWithPassword, useValue: signUp },
      { provide: SignInWithPassword, useValue: signIn },
      { provide: RefreshSession, useValue: refreshSession },
      { provide: SignOut, useValue: signOut },
      { provide: AUTH_HTTP_OPTIONS, useValue: { dashboardOrigin: DASHBOARD_ORIGIN, clock } },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.register(fastifyCookie);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;

  function post(
    url: string,
    options: {
      payload?: Record<string, unknown>;
      cookie?: string;
      origin?: string | null;
      userAgent?: string;
      remoteAddress?: string;
    } = {},
  ): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = {};
    if (options.cookie !== undefined) {
      headers["cookie"] = `${REFRESH_COOKIE_NAME}=${options.cookie}`;
    }
    if (options.origin !== null) {
      headers["origin"] = options.origin ?? DASHBOARD_ORIGIN;
    }
    if (options.userAgent !== undefined) {
      headers["user-agent"] = options.userAgent;
    }
    return created.inject({
      method: "POST",
      url,
      headers,
      payload: options.payload,
      remoteAddress: options.remoteAddress,
    });
  }

  function addPasswordUser(): User {
    const user = User.registerWithPassword({
      id: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55"),
      email: EmailAddress.create("ada@example.com"),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: passwords.seed(PASSWORD),
      securityStamp: "stamp-1",
      now: T0,
    });
    store.users.set(user.id.value, user);
    return user;
  }

  /** Signs up through the route and returns the refresh token from the cookie. */
  async function signUpThroughRoute(): Promise<string> {
    const response = await post("/auth/signup", { payload: SIGN_UP_BODY });
    expect(response.statusCode).toBe(201);
    const cookie = refreshCookieOf(response);
    if (cookie === undefined) {
      throw new Error("signup set no refresh cookie");
    }
    return cookie.value;
  }

  function onlyUser(): User {
    const [user] = [...store.users.values()];
    if (user === undefined) {
      throw new Error("expected a stored user");
    }
    return user;
  }

  return {
    store,
    tokens,
    accessTokens,
    post,
    addPasswordUser,
    signUpThroughRoute,
    onlyUser,
  };
}

function expectSessionBody(
  body: Record<string, unknown>,
  user: { id: string; emailVerifiedAt: string | null },
): void {
  expect(Object.keys(body).sort()).toEqual(["access_token", "expires_in", "token_type", "user"]);
  expect(body["token_type"]).toBe("Bearer");
  expect(body["expires_in"]).toBe(900);
  expect(typeof body["access_token"]).toBe("string");
  expect(asRecord(body["user"])).toEqual({
    id: user.id,
    email: "ada@example.com",
    display_name: "Ada Lovelace",
    email_verified_at: user.emailVerifiedAt,
  });
}

describe("AuthController signup", () => {
  it("answers 201 with the user, an access token and the refresh cookie", async () => {
    const { post, onlyUser } = await setup();

    const response = await post("/auth/signup", { payload: SIGN_UP_BODY });

    expect(response.statusCode).toBe(201);
    const id = onlyUser().id.value.replaceAll("-", "");
    expectSessionBody(bodyOf(response), { id: `usr_${id}`, emailVerifiedAt: null });
  });

  it("sets the refresh cookie with the Q6 attributes", async () => {
    const { post } = await setup();

    const response = await post("/auth/signup", { payload: SIGN_UP_BODY });

    const cookie = refreshCookieOf(response);
    expect(cookie?.name).toBe("__Secure-vf_rt");
    expect(cookie?.attributes.get("path")).toBe("/api/v1/auth");
    expect(cookie?.attributes.get("max-age")).toBe(String(FOURTEEN_DAYS_IN_SECONDS));
    expect(cookie?.attributes.has("httponly")).toBe(true);
    expect(cookie?.attributes.has("secure")).toBe(true);
    expect(cookie?.attributes.get("samesite")?.toLowerCase()).toBe("strict");
    // Security: no Domain attribute, so the cookie is host-only.
    expect(cookie?.attributes.has("domain")).toBe(false);
  });

  it("puts the refresh token in the cookie and never in the body", async () => {
    const { post, tokens } = await setup();

    const response = await post("/auth/signup", { payload: SIGN_UP_BODY });

    const issuedForSession = tokens.issued.at(-1)?.value;
    expect(issuedForSession).toBeDefined();
    expect(refreshCookieOf(response)?.value).toBe(issuedForSession);
    expect(response.body).not.toContain(issuedForSession ?? "");
  });

  it("refuses an unknown body field with 400 VF_VALIDATION_FAILED", async () => {
    const { post, store } = await setup();

    const response = await post("/auth/signup", {
      payload: { ...SIGN_UP_BODY, is_admin: true },
    });

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.users.size).toBe(0);
    expect(refreshCookieOf(response)).toBeUndefined();
  });

  it("refuses a missing field with 400 VF_VALIDATION_FAILED", async () => {
    const { post, store } = await setup();

    const response = await post("/auth/signup", {
      payload: { email: "ada@example.com", password: PASSWORD },
    });

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.users.size).toBe(0);
  });

  it("never echoes the submitted password, in a success or an error body", async () => {
    const { post } = await setup();

    const created = await post("/auth/signup", { payload: SIGN_UP_BODY });
    const conflict = await post("/auth/signup", { payload: SIGN_UP_BODY });
    const invalid = await post("/auth/signup", {
      payload: { ...SIGN_UP_BODY, extra: "x" },
    });

    expect(created.statusCode).toBe(201);
    expect(conflict.statusCode).toBe(409);
    expect(invalid.statusCode).toBe(400);
    for (const response of [created, conflict, invalid]) {
      expect(response.body).not.toContain(PASSWORD);
    }
  });
});

describe("AuthController login", () => {
  it("answers 200 with the same body shape as signup and a refresh cookie", async () => {
    const { post, addPasswordUser, tokens } = await setup();
    const user = addPasswordUser();

    const response = await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD },
    });

    expect(response.statusCode).toBe(200);
    expectSessionBody(bodyOf(response), {
      id: `usr_${user.id.value.replaceAll("-", "")}`,
      emailVerifiedAt: null,
    });
    expect(refreshCookieOf(response)?.value).toBe(tokens.issued.at(-1)?.value);
    expect(refreshCookieOf(response)?.attributes.get("path")).toBe(REFRESH_COOKIE_PATH);
  });

  it("gives email_verified_at as an ISO string for a verified user", async () => {
    const { post, addPasswordUser } = await setup();
    addPasswordUser().markEmailVerified(T0);

    const response = await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD },
    });

    expect(asRecord(bodyOf(response)["user"])["email_verified_at"]).toBe(
      "2026-12-08T10:00:00.000Z",
    );
  });

  it("stores the client's ip and user-agent on the new refresh token row", async () => {
    const { post, addPasswordUser, store } = await setup();
    addPasswordUser();

    await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD },
      userAgent: "Mozilla/5.0 (test)",
      remoteAddress: "203.0.113.9",
    });

    const [row] = [...store.refreshTokens.values()];
    expect(row?.ip).toBe("203.0.113.9");
    expect(row?.userAgent).toBe("Mozilla/5.0 (test)");
  });

  it("answers a wrong password and an unknown email identically, without a cookie", async () => {
    const { post, addPasswordUser } = await setup();
    addPasswordUser();

    const wrongPassword = await post("/auth/login", {
      payload: { email: "ada@example.com", password: "wrong horse battery!!" },
    });
    const unknownEmail = await post("/auth/login", {
      payload: { email: "nobody@example.com", password: "wrong horse battery!!" },
    });

    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(bodyOf(wrongPassword)["code"]).toBe("VF_INVALID_CREDENTIALS");
    expect(bodyWithoutRequestId(wrongPassword)).toEqual(bodyWithoutRequestId(unknownEmail));
    expect(refreshCookieOf(wrongPassword)).toBeUndefined();
    expect(refreshCookieOf(unknownEmail)).toBeUndefined();
  });

  it("refuses an unknown body field with 400 VF_VALIDATION_FAILED", async () => {
    const { post } = await setup();

    const response = await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD, remember: true },
    });

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });
});

describe("AuthController refresh", () => {
  it("answers 200 with a new cookie value and the session body", async () => {
    const { post, signUpThroughRoute, onlyUser } = await setup();
    const oldToken = await signUpThroughRoute();

    const response = await post("/auth/refresh", { cookie: oldToken });

    expect(response.statusCode).toBe(200);
    const newCookie = refreshCookieOf(response);
    expect(newCookie).toBeDefined();
    expect(newCookie?.value).not.toBe(oldToken);
    expect(newCookie?.attributes.get("path")).toBe(REFRESH_COOKIE_PATH);
    expect(newCookie?.attributes.get("max-age")).toBe(String(FOURTEEN_DAYS_IN_SECONDS));
    expectSessionBody(bodyOf(response), {
      id: `usr_${onlyUser().id.value.replaceAll("-", "")}`,
      emailVerifiedAt: null,
    });
    expect(response.body).not.toContain(newCookie?.value ?? "");
  });

  it("reflects the user's current email verification in email_verified_at", async () => {
    const { post, signUpThroughRoute, onlyUser } = await setup();
    const oldToken = await signUpThroughRoute();
    onlyUser().markEmailVerified(T0);

    const response = await post("/auth/refresh", { cookie: oldToken });

    expect(response.statusCode).toBe(200);
    expect(asRecord(bodyOf(response)["user"])["email_verified_at"]).toBe(
      "2026-12-08T10:00:00.000Z",
    );
  });

  it("stores the client's ip and user-agent on the rotated token", async () => {
    const { post, signUpThroughRoute, store } = await setup();
    const oldToken = await signUpThroughRoute();

    await post("/auth/refresh", {
      cookie: oldToken,
      userAgent: "Firefox/130",
      remoteAddress: "198.51.100.20",
    });

    const rows = [...store.refreshTokens.values()];
    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.ip === "198.51.100.20" && row.userAgent === "Firefox/130")).toBe(
      true,
    );
  });

  it("refuses a foreign Origin with 403 VF_FORBIDDEN, keeps the token and sets no cookie", async () => {
    const { post, signUpThroughRoute } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/refresh", { cookie: token, origin: "https://evil.test" });

    expect(response.statusCode).toBe(403);
    expect(bodyOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(response.headers["set-cookie"]).toBeUndefined();
    const retry = await post("/auth/refresh", { cookie: token });
    expect(retry.statusCode).toBe(200);
  });

  it("refuses a missing Origin with 403 VF_FORBIDDEN and does not rotate", async () => {
    const { post, signUpThroughRoute, store } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/refresh", { cookie: token, origin: null });

    expect(response.statusCode).toBe(403);
    expect(bodyOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(store.refreshTokens.size).toBe(1);
  });

  it("refuses an Origin with a trailing slash or a different scheme", async () => {
    const { post, signUpThroughRoute, store } = await setup();
    const token = await signUpThroughRoute();

    for (const origin of [`${DASHBOARD_ORIGIN}/`, "http://app.vetoflux.test"]) {
      const response = await post("/auth/refresh", { cookie: token, origin });
      expect(response.statusCode).toBe(403);
      expect(bodyOf(response)["code"]).toBe("VF_FORBIDDEN");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
    expect(store.refreshTokens.size).toBe(1);
  });

  it("answers a replayed token with 401 VF_REFRESH_REUSED and clears the cookie", async () => {
    const { post, signUpThroughRoute } = await setup();
    const oldToken = await signUpThroughRoute();
    const rotated = await post("/auth/refresh", { cookie: oldToken });
    expect(rotated.statusCode).toBe(200);

    const replay = await post("/auth/refresh", { cookie: oldToken });

    expect(replay.statusCode).toBe(401);
    expect(bodyOf(replay)["code"]).toBe("VF_REFRESH_REUSED");
    expectRefreshCookieCleared(replay);
  });

  it("answers a request without a cookie with 401 VF_UNAUTHENTICATED and clears the cookie", async () => {
    const { post } = await setup();

    const response = await post("/auth/refresh");

    expect(response.statusCode).toBe(401);
    expect(bodyOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expectRefreshCookieCleared(response);
  });

  it("answers 500 and keeps the cookie when signing fails", async () => {
    const { post, signUpThroughRoute, accessTokens } = await setup();
    const token = await signUpThroughRoute();
    accessTokens.failWith(new Error("signing key unavailable"));

    const response = await post("/auth/refresh", { cookie: token });

    expect(response.statusCode).toBe(500);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(response.body).not.toContain("signing key unavailable");
  });
});

describe("AuthController logout", () => {
  it("answers 204 with an empty body, clears the cookie and ends the session", async () => {
    const { post, signUpThroughRoute } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/logout", { cookie: token });

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    expectRefreshCookieCleared(response);
    const refresh = await post("/auth/refresh", { cookie: token });
    expect(refresh.statusCode).toBe(401);
  });

  it("answers a request without a cookie with 401 VF_UNAUTHENTICATED and clears the cookie", async () => {
    const { post } = await setup();

    const response = await post("/auth/logout");

    expect(response.statusCode).toBe(401);
    expect(bodyOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expectRefreshCookieCleared(response);
  });

  it("refuses a foreign Origin with 403, sets no cookie and leaves the session alive", async () => {
    const { post, signUpThroughRoute } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/logout", { cookie: token, origin: "https://evil.test" });

    expect(response.statusCode).toBe(403);
    expect(bodyOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(response.headers["set-cookie"]).toBeUndefined();
    const refresh = await post("/auth/refresh", { cookie: token });
    expect(refresh.statusCode).toBe(200);
  });

  it("refuses a missing Origin with 403 and leaves the session alive", async () => {
    const { post, signUpThroughRoute } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/logout", { cookie: token, origin: null });

    expect(response.statusCode).toBe(403);
    expect(response.headers["set-cookie"]).toBeUndefined();
    const refresh = await post("/auth/refresh", { cookie: token });
    expect(refresh.statusCode).toBe(200);
  });
});

describe("AuthController metadata", () => {
  it("is public, so the authentication guard lets all four routes through", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, AuthController)).toBe(true);
  });

  it("answers 200 for login and refresh, not Nest's default 201", async () => {
    const { post, addPasswordUser } = await setup();
    addPasswordUser();
    const login = await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD },
    });
    const token = refreshCookieOf(login)?.value;

    expect(login.statusCode).toBe(200);
    expect(token).toBeDefined();
    const refresh = await post("/auth/refresh", { cookie: token });
    expect(refresh.statusCode).toBe(200);
  });
});
