import fastifyCookie from "@fastify/cookie";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeAccessTokens } from "../../../../../../test/fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FakePasswordHasher } from "../../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { IS_PUBLIC_KEY } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { SignupRequest } from "../../../domain/entities/signup-request.entity.ts";
import { RefreshSessionUseCase } from "../../../application/use-cases/refresh-session.use-case.ts";
import { REFRESH_SESSION } from "../../../application/ports/use-cases/refresh-session.use-case.port.ts";
import { IssueSessionUseCase } from "../../../application/use-cases/issue-session.use-case.ts";
import { SignInWithPasswordUseCase } from "../../../application/use-cases/sign-in-with-password.use-case.ts";
import { SIGN_IN_WITH_PASSWORD } from "../../../application/ports/use-cases/sign-in-with-password.use-case.port.ts";
import { SignOutUseCase } from "../../../application/use-cases/sign-out.use-case.ts";
import { SIGN_OUT } from "../../../application/ports/use-cases/sign-out.use-case.port.ts";
import { CompleteSignUpUseCase } from "../../../application/use-cases/complete-sign-up.use-case.ts";
import { COMPLETE_SIGN_UP } from "../../../application/ports/use-cases/complete-sign-up.use-case.port.ts";
import { StartSignUpUseCase } from "../../../application/use-cases/start-sign-up.use-case.ts";
import { START_SIGN_UP } from "../../../application/ports/use-cases/start-sign-up.use-case.port.ts";
import { User } from "../../../domain/entities/user.entity.ts";
import { LockoutPolicy } from "../../../domain/services/lockout-policy.ts";
import { DisplayName } from "../../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from "../cookies/refresh-token.cookie.ts";
import { AUTH_HTTP_OPTIONS, AuthController } from "./auth.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const PASSWORD = "correct horse battery";
const START_BODY = { email: "ada@example.com" };
const COMPLETE_BODY = {
  password: PASSWORD,
  display_name: "Ada Lovelace",
};
const VERIFIED_AT_ISO = "2026-12-08T10:00:00.000Z";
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

// The envelope's `data`: what the route answered, without `statusCode` and `message`.
function dataOf(response: LightMyRequestResponse): Record<string, unknown> {
  const data: unknown = bodyOf(response)["data"];
  if (typeof data !== "object" || data === null) {
    throw new Error("expected data to be an object");
  }
  return Object.fromEntries(Object.entries(data));
}

function bodyWithoutRequestId(response: LightMyRequestResponse): Record<string, unknown> {
  const body = bodyOf(response);
  const error: unknown = body["error"];
  if (typeof error !== "object" || error === null) {
    return body;
  }
  return {
    ...body,
    error: Object.fromEntries(Object.entries(error).filter(([key]) => key !== "requestId")),
  };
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
  const issueSession = new IssueSessionUseCase({ tokens, accessTokens, ids, clock });
  const startSignUp = new StartSignUpUseCase({
    transaction,
    tokens,
    ids,
    clock,
    settings: {
      dashboardOrigin: DASHBOARD_ORIGIN,
      signupCompletePath: "/signup/complete",
      loginPath: "/login",
    },
  });
  const completeSignUp = new CompleteSignUpUseCase({
    transaction,
    passwords,
    tokens,
    ids,
    clock,
    issueSession,
  });
  const signIn = new SignInWithPasswordUseCase({
    lookup,
    transaction,
    passwords,
    clock,
    lockout: new LockoutPolicy(),
    issueSession,
  });
  const refreshSession = new RefreshSessionUseCase({
    lookup,
    transaction,
    tokens,
    accessTokens,
    ids,
    clock,
  });
  const signOut = new SignOutUseCase({ lookup, transaction, tokens, clock });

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
      { provide: START_SIGN_UP, useValue: startSignUp },
      { provide: COMPLETE_SIGN_UP, useValue: completeSignUp },
      { provide: SIGN_IN_WITH_PASSWORD, useValue: signIn },
      { provide: REFRESH_SESSION, useValue: refreshSession },
      { provide: SIGN_OUT, useValue: signOut },
      { provide: AUTH_HTTP_OPTIONS, useValue: { dashboardOrigin: DASHBOARD_ORIGIN, clock } },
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

  /** The token the last sign-up email carried in its link's fragment. */
  function lastSignupToken(): string {
    const email = store.signupEmails.at(-1);
    if (email === undefined) {
      throw new Error("no sign-up email was queued");
    }
    const token = new URL(email.signupUrl).hash.replace("#token=", "");
    return decodeURIComponent(token);
  }

  /** Signs up through both routes and returns the refresh token from the cookie. */
  async function signUpThroughRoute(): Promise<string> {
    const started = await post("/auth/signup/start", { payload: START_BODY });
    expect(started.statusCode).toBe(202);
    const response = await post("/auth/signup/complete", {
      payload: { token: lastSignupToken(), ...COMPLETE_BODY },
    });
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
    lastSignupToken,
    onlyUser,
    passwords,
  };
}

function expectSessionBody(
  body: Record<string, unknown>,
  user: { id: string; emailVerifiedAt: string },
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

const MAX_STARTS_PER_HOUR = 3;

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

describe("AuthController signup/start", () => {
  it("answers a rate-limited email with 429 VF_RATE_LIMITED and queues nothing more", async () => {
    const { post, store } = await setup();
    for (let i = 0; i < MAX_STARTS_PER_HOUR; i += 1) {
      const accepted = await post("/auth/signup/start", { payload: START_BODY });
      expect(accepted.statusCode).toBe(202);
    }

    const response = await post("/auth/signup/start", { payload: START_BODY });

    expect(response.statusCode).toBe(429);
    expect(errorOf(response)["code"]).toBe("VF_RATE_LIMITED");
    expect(store.signupRequests.size).toBe(MAX_STARTS_PER_HOUR);
    expect(store.signupEmails).toHaveLength(MAX_STARTS_PER_HOUR);
    expect(response.headers["set-cookie"]).toBeUndefined();
  });

  it("refuses an unknown body field with 400 VF_VALIDATION_FAILED and starts nothing", async () => {
    const { post, store } = await setup();

    const response = await post("/auth/signup/start", {
      payload: { ...START_BODY, is_admin: true },
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.signupRequests.size).toBe(0);
  });

  it("refuses a missing or non-string email with 400 VF_VALIDATION_FAILED and starts nothing", async () => {
    const { post, store } = await setup();

    const missing = await post("/auth/signup/start", { payload: {} });
    const notText = await post("/auth/signup/start", { payload: { email: 42 } });

    for (const response of [missing, notText]) {
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    }
    expect(store.signupRequests.size).toBe(0);
  });

  it("refuses an email longer than 254 characters with 400, without echoing it or starting", async () => {
    const { post, store } = await setup();
    const tooLong = `${"a".repeat(250)}@example.com`;

    const response = await post("/auth/signup/start", { payload: { email: tooLong } });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(response.body).not.toContain(tooLong);
    expect(store.signupRequests.size).toBe(0);
  });

  it("accepts an email of exactly 254 characters with 202", async () => {
    const { post } = await setup();
    const atLimit = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.com`;
    expect(atLimit).toHaveLength(254);

    const response = await post("/auth/signup/start", { payload: { email: atLimit } });

    expect(response.statusCode).toBe(202);
  });

  it("answers 202 with only a status and message, and no Set-Cookie, for a new email", async () => {
    const { post, store } = await setup();

    const response = await post("/auth/signup/start", { payload: START_BODY });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toStrictEqual({
      statusCode: 202,
      message: "If this email can be used, a sign-up link is on its way.",
    });
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(store.signupEmails).toHaveLength(1);
  });

  it("answers a new email and an existing email with byte-identical responses", async () => {
    const { post, addPasswordUser, store } = await setup();
    addPasswordUser();

    const existing = await post("/auth/signup/start", { payload: START_BODY });
    const fresh = await post("/auth/signup/start", { payload: { email: "new@example.com" } });

    expect(existing.statusCode).toBe(202);
    expect(fresh.statusCode).toBe(202);
    expect(existing.rawPayload.equals(fresh.rawPayload)).toBe(true);
    const comparable = (response: LightMyRequestResponse): Record<string, unknown> =>
      Object.fromEntries(Object.entries(response.headers).filter(([name]) => name !== "date"));
    expect(comparable(existing)).toEqual(comparable(fresh));
    // Only the email differs: the existing account gets the other template.
    expect(store.existingAccountEmails).toHaveLength(1);
    expect(store.signupEmails).toHaveLength(1);
  });

  it("passes the email and the client ip to StartSignUp", async () => {
    const { post, store } = await setup();

    await post("/auth/signup/start", { payload: START_BODY, remoteAddress: "203.0.113.9" });

    const [request] = [...store.signupRequests.values()];
    expect(request?.email.value).toBe("ada@example.com");
    expect(request?.requestedIp).toBe("203.0.113.9");
  });
});

describe("AuthController signup/complete", () => {
  it("answers a token that was never issued with 400 VF_TOKEN_INVALID and no cookie", async () => {
    const { post, store } = await setup();

    const response = await post("/auth/signup/complete", {
      payload: { token: "never-issued", ...COMPLETE_BODY },
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_TOKEN_INVALID");
    expect(refreshCookieOf(response)).toBeUndefined();
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(store.users.size).toBe(0);
  });

  it("answers a used token with 400 VF_TOKEN_INVALID and no cookie", async () => {
    const { post, lastSignupToken, store } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });
    const token = lastSignupToken();
    const first = await post("/auth/signup/complete", { payload: { token, ...COMPLETE_BODY } });
    expect(first.statusCode).toBe(201);

    const second = await post("/auth/signup/complete", { payload: { token, ...COMPLETE_BODY } });

    expect(second.statusCode).toBe(400);
    expect(errorOf(second)["code"]).toBe("VF_TOKEN_INVALID");
    expect(refreshCookieOf(second)).toBeUndefined();
    expect(store.users.size).toBe(1);
  });

  it("answers 409 VF_CONFLICT with no cookie when the email got an account after the link was sent", async () => {
    const { post, lastSignupToken, addPasswordUser, store } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });
    const token = lastSignupToken();
    addPasswordUser();

    const response = await post("/auth/signup/complete", { payload: { token, ...COMPLETE_BODY } });

    expect(response.statusCode).toBe(409);
    expect(errorOf(response)["code"]).toBe("VF_CONFLICT");
    expect(refreshCookieOf(response)).toBeUndefined();
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(store.users.size).toBe(1);
    expect(store.refreshTokens.size).toBe(0);
  });

  it("answers 201 with the verified user, an access token and the refresh cookie", async () => {
    const { post, lastSignupToken, onlyUser } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });

    const response = await post("/auth/signup/complete", {
      payload: { token: lastSignupToken(), ...COMPLETE_BODY },
    });

    expect(response.statusCode).toBe(201);
    const id = onlyUser().id.value.replaceAll("-", "");
    expectSessionBody(dataOf(response), { id: `usr_${id}`, emailVerifiedAt: VERIFIED_AT_ISO });
  });

  it("sets the refresh cookie with the Q6 attributes", async () => {
    const { post, lastSignupToken } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });

    const response = await post("/auth/signup/complete", {
      payload: { token: lastSignupToken(), ...COMPLETE_BODY },
    });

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
    const { post, lastSignupToken, tokens } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });

    const response = await post("/auth/signup/complete", {
      payload: { token: lastSignupToken(), ...COMPLETE_BODY },
    });

    const issuedForSession = tokens.issued.at(-1)?.value;
    expect(issuedForSession).toBeDefined();
    expect(refreshCookieOf(response)?.value).toBe(issuedForSession);
    expect(response.body).not.toContain(issuedForSession ?? "");
  });

  it("stores the client's ip and user-agent on the new refresh token row", async () => {
    const { post, lastSignupToken, store } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });

    await post("/auth/signup/complete", {
      payload: { token: lastSignupToken(), ...COMPLETE_BODY },
      userAgent: "Mozilla/5.0 (test)",
      remoteAddress: "203.0.113.9",
    });

    const [row] = [...store.refreshTokens.values()];
    expect(row?.ip).toBe("203.0.113.9");
    expect(row?.userAgent).toBe("Mozilla/5.0 (test)");
  });

  it("refuses an unknown body field with 400 VF_VALIDATION_FAILED and uses up nothing", async () => {
    const { post, lastSignupToken, store } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });

    const response = await post("/auth/signup/complete", {
      payload: { token: lastSignupToken(), ...COMPLETE_BODY, is_admin: true },
    });

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(store.users.size).toBe(0);
    expect(
      [...store.signupRequests.values()].every((request: SignupRequest) => request.usedAt === null),
    ).toBe(true);
    expect(refreshCookieOf(response)).toBeUndefined();
  });

  it("refuses a missing field with 400 VF_VALIDATION_FAILED", async () => {
    const { post, lastSignupToken, store } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });
    const token = lastSignupToken();

    const noToken = await post("/auth/signup/complete", { payload: COMPLETE_BODY });
    const noPassword = await post("/auth/signup/complete", {
      payload: { token, display_name: "Ada Lovelace" },
    });
    const noName = await post("/auth/signup/complete", { payload: { token, password: PASSWORD } });

    for (const response of [noToken, noPassword, noName]) {
      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    }
    expect(store.users.size).toBe(0);
  });

  it.each([
    ["token", 44],
    ["password", 129],
    ["display_name", 101],
  ])(
    "refuses a %s of %i characters with 400 VF_VALIDATION_FAILED, without echoing it or calling the use case",
    async (field, length) => {
      const { post, lastSignupToken, store, passwords } = await setup();
      await post("/auth/signup/start", { payload: START_BODY });
      const tooLong = "z".repeat(length);

      const response = await post("/auth/signup/complete", {
        payload: { token: lastSignupToken(), ...COMPLETE_BODY, [field]: tooLong },
      });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
      expect(response.body).not.toContain(tooLong);
      expect(store.users.size).toBe(0);
      expect(passwords.hashed).toHaveLength(0);
      expect(refreshCookieOf(response)).toBeUndefined();
    },
  );

  it("never echoes the submitted password, in a success or an error body", async () => {
    const { post, lastSignupToken } = await setup();
    await post("/auth/signup/start", { payload: START_BODY });
    const token = lastSignupToken();

    const created = await post("/auth/signup/complete", { payload: { token, ...COMPLETE_BODY } });
    const used = await post("/auth/signup/complete", { payload: { token, ...COMPLETE_BODY } });
    const invalid = await post("/auth/signup/complete", {
      payload: { token, ...COMPLETE_BODY, extra: "x" },
    });

    expect(created.statusCode).toBe(201);
    expect(used.statusCode).toBe(400);
    expect(invalid.statusCode).toBe(400);
    for (const response of [created, used, invalid]) {
      expect(response.body).not.toContain(PASSWORD);
    }
  });
});

describe("AuthController removed routes", () => {
  it("has no POST /auth/signup any more", async () => {
    const { post } = await setup();

    const response = await post("/auth/signup", {
      payload: { ...START_BODY, ...COMPLETE_BODY },
    });

    expect(response.statusCode).toBe(404);
  });
});

describe("AuthController login", () => {
  it("answers 200 with the same body shape as signup/complete and a refresh cookie", async () => {
    const { post, addPasswordUser, tokens } = await setup();
    const user = addPasswordUser();

    const response = await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD },
    });

    expect(response.statusCode).toBe(200);
    expectSessionBody(dataOf(response), {
      id: `usr_${user.id.value.replaceAll("-", "")}`,
      emailVerifiedAt: VERIFIED_AT_ISO,
    });
    expect(refreshCookieOf(response)?.value).toBe(tokens.issued.at(-1)?.value);
    expect(refreshCookieOf(response)?.attributes.get("path")).toBe(REFRESH_COOKIE_PATH);
  });

  it("gives email_verified_at as an ISO string for a verified user", async () => {
    const { post, addPasswordUser } = await setup();
    addPasswordUser();

    const response = await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD },
    });

    expect(asRecord(dataOf(response)["user"])["email_verified_at"]).toBe(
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
    expect(errorOf(wrongPassword)["code"]).toBe("VF_INVALID_CREDENTIALS");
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
    expect(errorOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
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
    expectSessionBody(dataOf(response), {
      id: `usr_${onlyUser().id.value.replaceAll("-", "")}`,
      emailVerifiedAt: VERIFIED_AT_ISO,
    });
    expect(response.body).not.toContain(newCookie?.value ?? "");
  });

  it("gives email_verified_at as an ISO string for the signed-up user", async () => {
    const { post, signUpThroughRoute } = await setup();
    const oldToken = await signUpThroughRoute();

    const response = await post("/auth/refresh", { cookie: oldToken });

    expect(response.statusCode).toBe(200);
    expect(asRecord(dataOf(response)["user"])["email_verified_at"]).toBe(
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
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(response.headers["set-cookie"]).toBeUndefined();
    const retry = await post("/auth/refresh", { cookie: token });
    expect(retry.statusCode).toBe(200);
  });

  it("refuses a missing Origin with 403 VF_FORBIDDEN and does not rotate", async () => {
    const { post, signUpThroughRoute, store } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/refresh", { cookie: token, origin: null });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(store.refreshTokens.size).toBe(1);
  });

  it("refuses an Origin with a trailing slash or a different scheme", async () => {
    const { post, signUpThroughRoute, store } = await setup();
    const token = await signUpThroughRoute();

    for (const origin of [`${DASHBOARD_ORIGIN}/`, "http://app.vetoflux.test"]) {
      const response = await post("/auth/refresh", { cookie: token, origin });
      expect(response.statusCode).toBe(403);
      expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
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
    expect(errorOf(replay)["code"]).toBe("VF_REFRESH_REUSED");
    expectRefreshCookieCleared(replay);
  });

  it("answers a request without a cookie with 401 VF_UNAUTHENTICATED and clears the cookie", async () => {
    const { post } = await setup();

    const response = await post("/auth/refresh");

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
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
  it("answers 200 with only a status and message, clears the cookie and ends the session", async () => {
    const { post, signUpThroughRoute } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/logout", { cookie: token });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ statusCode: 200, message: "Signed out." });
    expectRefreshCookieCleared(response);
    const refresh = await post("/auth/refresh", { cookie: token });
    expect(refresh.statusCode).toBe(401);
  });

  it("answers a request without a cookie with 401 VF_UNAUTHENTICATED and clears the cookie", async () => {
    const { post } = await setup();

    const response = await post("/auth/logout");

    expect(response.statusCode).toBe(401);
    expect(errorOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expectRefreshCookieCleared(response);
  });

  it("refuses a foreign Origin with 403, sets no cookie and leaves the session alive", async () => {
    const { post, signUpThroughRoute } = await setup();
    const token = await signUpThroughRoute();

    const response = await post("/auth/logout", { cookie: token, origin: "https://evil.test" });

    expect(response.statusCode).toBe(403);
    expect(errorOf(response)["code"]).toBe("VF_FORBIDDEN");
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
  const EXPECTED_PATHS = ["login", "logout", "refresh", "signup/complete", "signup/start"];

  // Found by route metadata, not by method name, so renaming a handler does not break the test.
  function routeHandlers(): { path: string; handler: object }[] {
    return Object.getOwnPropertyNames(AuthController.prototype).flatMap((name) => {
      // The constructor is the class itself, whose "path" is the controller prefix, not a route.
      if (name === "constructor") {
        return [];
      }
      const handler: unknown = Object.getOwnPropertyDescriptor(
        AuthController.prototype,
        name,
      )?.value;
      if (typeof handler !== "function") {
        return [];
      }
      const path: unknown = Reflect.getMetadata("path", handler);
      return typeof path === "string" ? [{ path, handler }] : [];
    });
  }

  it("is not public as a whole class, so a new route is protected until it is marked", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, AuthController)).toBeUndefined();
  });

  it("has exactly the five routes", () => {
    expect(
      routeHandlers()
        .map((route) => route.path)
        .sort(),
    ).toEqual(EXPECTED_PATHS);
  });

  it.each(EXPECTED_PATHS)("marks the %s handler public", (path) => {
    const route = routeHandlers().find((candidate) => candidate.path === path);

    expect(route).toBeDefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, route?.handler ?? {})).toBe(true);
  });

  it("answers 202 for signup/start, 201 for signup/complete and 200 for login and refresh", async () => {
    const { post, lastSignupToken, addPasswordUser } = await setup();
    addPasswordUser();
    const start = await post("/auth/signup/start", { payload: { email: "new@example.com" } });
    const complete = await post("/auth/signup/complete", {
      payload: { token: lastSignupToken(), ...COMPLETE_BODY },
    });
    const login = await post("/auth/login", {
      payload: { email: "ada@example.com", password: PASSWORD },
    });
    const token = refreshCookieOf(login)?.value;

    expect(start.statusCode).toBe(202);
    expect(complete.statusCode).toBe(201);
    expect(login.statusCode).toBe(200);
    expect(token).toBeDefined();
    const refresh = await post("/auth/refresh", { cookie: token });
    expect(refresh.statusCode).toBe(200);
  });
});
