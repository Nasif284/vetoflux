import fastifyCookie from "@fastify/cookie";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeDelay } from "../../../../../../test/fakes/identity/services/fake-delay.ts";
import { FakePasswordHasher } from "../../../../../../test/fakes/identity/services/fake-password-hasher.ts";
import { FakeRateLimiter } from "../../../../../../test/fakes/identity/services/fake-rate-limiter.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { REFRESH_COOKIE_NAME } from "../../../../../shared/interface/http/cookies/refresh-token.cookie.ts";
import { IS_PUBLIC_KEY } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import { ResponseEnvelopeInterceptor } from "../../../../../shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { REQUEST_PASSWORD_RESET } from "../../../application/ports/use-cases/request-password-reset.use-case.port.ts";
import { RESET_PASSWORD } from "../../../application/ports/use-cases/reset-password.use-case.port.ts";
import { RequestPasswordResetUseCase } from "../../../application/use-cases/request-password-reset.use-case.ts";
import { ResetPasswordUseCase } from "../../../application/use-cases/reset-password.use-case.ts";
import { User } from "../../../domain/entities/user.entity.ts";
import { DisplayName } from "../../../domain/value-objects/display-name.value-object.ts";
import { PasswordController } from "./password.controller.ts";

const T0 = new Date("2026-12-22T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const KNOWN_EMAIL = "ada@example.com";
const NEW_PASSWORD = "correct horse battery staple";
const LIMIT = { limit: 3, windowSeconds: 3600 };
const IP_LIMIT = { limit: 20, windowSeconds: 3600 };

type LightMyRequestResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

let app: NestFastifyApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

function withoutRequestId(response: LightMyRequestResponse): Record<string, unknown> {
  const body = asRecord(response.json());
  if (body["error"] === undefined) {
    return body;
  }
  const error = asRecord(body["error"]);
  delete error["requestId"];
  return { ...body, error };
}

function errorCodeOf(response: LightMyRequestResponse): unknown {
  return asRecord(asRecord(response.json())["error"])["code"];
}

async function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const rateLimiter = new FakeRateLimiter();
  rateLimiter.retryAfterSeconds = 2400;
  const passwords = new FakePasswordHasher();
  const requestReset = new RequestPasswordResetUseCase({
    lookup: transaction.lookups,
    transaction,
    tokens,
    rateLimiter,
    delay: new FakeDelay(),
    ids,
    clock,
    settings: {
      dashboardOrigin: DASHBOARD_ORIGIN,
      resetPasswordPath: "/reset-password",
      perEmail: LIMIT,
      perIp: IP_LIMIT,
      minResponseMs: 400,
    },
  });
  const resetPassword = new ResetPasswordUseCase({
    lookup: transaction.lookups,
    transaction,
    tokens,
    passwords,
    rateLimiter,
    ids,
    clock,
    settings: { perIp: IP_LIMIT },
  });
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    destination: { write: (): void => undefined },
  });
  const moduleRef = await Test.createTestingModule({
    controllers: [PasswordController],
    providers: [
      { provide: REQUEST_PASSWORD_RESET, useValue: requestReset },
      { provide: RESET_PASSWORD, useValue: resetPassword },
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
    payload: Record<string, unknown>,
    options: { cookie?: string; remoteAddress?: string } = {},
  ): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = { origin: DASHBOARD_ORIGIN };
    if (options.cookie !== undefined) {
      headers["cookie"] = `${REFRESH_COOKIE_NAME}=${options.cookie}`;
    }
    return created.inject({
      method: "POST",
      url,
      headers,
      payload,
      remoteAddress: options.remoteAddress,
    });
  }

  function seedUser(): void {
    const user = User.registerWithPassword({
      id: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55"),
      email: EmailAddress.create(KNOWN_EMAIL),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: passwords.seed("old password value"),
      securityStamp: "stamp-1",
      now: T0,
    });
    store.users.set(user.id.value, user);
  }

  function lastResetToken(): string {
    const email = store.passwordResetEmails.at(-1);
    if (email === undefined) {
      throw new Error("no reset email was queued");
    }
    return decodeURIComponent(new URL(email.resetUrl).hash.replace("#token=", ""));
  }

  return { store, post, seedUser, lastResetToken, passwords };
}

describe("PasswordController: POST /auth/password/forgot", () => {
  it("answers byte-identical 202 bodies for an existing and an unknown email", async () => {
    const { post, seedUser, store } = await setup();
    seedUser();

    const known = await post("/auth/password/forgot", { email: KNOWN_EMAIL });
    const unknown = await post("/auth/password/forgot", { email: "nobody@example.com" });

    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(known.body).toBe(unknown.body);
    expect(known.json()).toEqual({
      statusCode: 202,
      message: "If an account exists for this email, a reset link is on its way.",
      data: null,
    });
    expect(known.headers["set-cookie"]).toBeUndefined();
    expect(store.passwordResetEmails).toHaveLength(1);
  });

  it("answers 400 VF_VALIDATION_FAILED for a malformed email, an over-long one or an unknown field", async () => {
    const { post, store } = await setup();

    for (const payload of [
      { email: "not-an-email" },
      { email: `${"a".repeat(250)}@x.io` },
      { email: KNOWN_EMAIL, userId: "x" },
      {},
    ]) {
      const response = await post("/auth/password/forgot", payload);
      expect(response.statusCode).toBe(400);
      expect(errorCodeOf(response)).toBe("VF_VALIDATION_FAILED");
    }
    expect(store.passwordResetEmails).toHaveLength(0);
  });

  it("answers the 4th request for one email with 429 VF_RATE_LIMITED and Retry-After", async () => {
    const { post } = await setup();
    for (let n = 0; n < 3; n += 1) {
      expect((await post("/auth/password/forgot", { email: KNOWN_EMAIL })).statusCode).toBe(202);
    }

    const response = await post("/auth/password/forgot", { email: KNOWN_EMAIL });

    expect(response.statusCode).toBe(429);
    expect(errorCodeOf(response)).toBe("VF_RATE_LIMITED");
    expect(response.headers["retry-after"]).toBe("2400");
  });
});

describe("PasswordController: POST /auth/password/reset", () => {
  it("answers 200, changes the password and clears the refresh cookie", async () => {
    const { post, seedUser, lastResetToken, passwords } = await setup();
    seedUser();
    await post("/auth/password/forgot", { email: KNOWN_EMAIL });

    const response = await post(
      "/auth/password/reset",
      { token: lastResetToken(), password: NEW_PASSWORD },
      { cookie: "some-old-refresh-token" },
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      statusCode: 200,
      message: "Password changed. You were signed out everywhere.",
      data: null,
    });
    expect(passwords.hashed).toEqual([NEW_PASSWORD]);
    const cookie = String(response.headers["set-cookie"] ?? "");
    expect(cookie).toContain(`${REFRESH_COOKIE_NAME}=;`);
    expect(cookie.toLowerCase()).toMatch(/max-age=0|expires=thu, 01 jan 1970/);
  });

  it("answers 400 VF_TOKEN_INVALID for a used link and for junk, with one body for both", async () => {
    const { post, seedUser, lastResetToken } = await setup();
    seedUser();
    await post("/auth/password/forgot", { email: KNOWN_EMAIL });
    const token = lastResetToken();
    expect((await post("/auth/password/reset", { token, password: NEW_PASSWORD })).statusCode).toBe(
      200,
    );

    const used = await post("/auth/password/reset", { token, password: NEW_PASSWORD });
    const junk = await post("/auth/password/reset", { token: "junk", password: NEW_PASSWORD });

    expect(used.statusCode).toBe(400);
    expect(errorCodeOf(used)).toBe("VF_TOKEN_INVALID");
    expect(withoutRequestId(used)).toEqual(withoutRequestId(junk));
    expect(used.headers["set-cookie"]).toBeUndefined();
  });

  it("answers 400 VF_VALIDATION_FAILED on password for a short or over-long password, or an over-long token", async () => {
    const { post } = await setup();

    const short = await post("/auth/password/reset", { token: "t", password: "short" });
    const long = await post("/auth/password/reset", { token: "t", password: "p".repeat(129) });
    const longToken = await post("/auth/password/reset", {
      token: "t".repeat(44),
      password: NEW_PASSWORD,
    });

    for (const response of [short, long, longToken]) {
      expect(response.statusCode).toBe(400);
      expect(errorCodeOf(response)).toBe("VF_VALIDATION_FAILED");
    }
    expect(short.body).not.toContain("short");
    const details: unknown = asRecord(asRecord(short.json())["error"])["details"];
    expect(details).toEqual([{ field: "password", rule: "length" }]);
  });
});

describe("PasswordController metadata", () => {
  it("is not public as a whole class, and both routes are public one by one", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, PasswordController)).toBeUndefined();
    const forgot: unknown = Object.getOwnPropertyDescriptor(
      PasswordController.prototype,
      "forgot",
    )?.value;
    const reset: unknown = Object.getOwnPropertyDescriptor(
      PasswordController.prototype,
      "reset",
    )?.value;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, forgot as object)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, reset as object)).toBe(true);
  });
});
