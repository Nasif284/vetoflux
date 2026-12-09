import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryIdentityLookupRepository } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-lookup.repository.ts";
import { InMemoryIdentityStore } from "../../../../../../test/fakes/identity/repositories/in-memory-identity-store.ts";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/identity/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/identity/services/fixed-clock.ts";
import { InMemoryIdentityTransaction } from "../../../../../../test/fakes/identity/services/in-memory-identity-transaction.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/identity/services/sequential-id-generator.ts";
import { FakeRequestAuthenticator } from "../../../../../../test/fakes/shared/services/fake-request-authenticator.ts";
import { ALLOW_UNVERIFIED_KEY } from "../../../../../shared/interface/http/decorators/allow-unverified.decorator.ts";
import { IS_PUBLIC_KEY } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { GlobalErrorFilter } from "../../../../../shared/interface/http/filters/error.filter.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
} from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { ResendVerificationEmail } from "../../../application/use-cases/resend-verification-email.use-case.ts";
import { VerifyEmail } from "../../../application/use-cases/verify-email.use-case.ts";
import { ActionToken } from "../../../domain/entities/action-token.entity.ts";
import { User } from "../../../domain/entities/user.entity.ts";
import { ActionTokenPurpose } from "../../../domain/value-objects/action-token-purpose.value-object.ts";
import { DisplayName } from "../../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import { EmailVerificationController } from "./email-verification.controller.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DASHBOARD_ORIGIN = "https://app.vetoflux.test";
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const EMAIL_VERIFY = ActionTokenPurpose.create("email_verify");
const MS_PER_MINUTE = 60_000;
const UNVERIFIED_BEARER = "unverified-user-bearer";
const VERIFIED_BEARER = "verified-user-bearer";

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

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  return asRecord(response.json());
}

async function setup() {
  const store = new InMemoryIdentityStore();
  const transaction = new InMemoryIdentityTransaction(store);
  const clock = new FixedClock(T0);
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const verifyEmail = new VerifyEmail({
    lookup: new InMemoryIdentityLookupRepository(store),
    transaction,
    tokens,
    clock,
  });
  const resend = new ResendVerificationEmail({
    transaction,
    tokens,
    ids,
    clock,
    settings: { dashboardOrigin: DASHBOARD_ORIGIN, verifyEmailPath: "/verify-email" },
  });
  // Both bearer values belong to the seeded user; one of them is an unverified session.
  const authenticator = new FakeRequestAuthenticator(
    new Map([
      [UNVERIFIED_BEARER, USER_ID.value],
      [VERIFIED_BEARER, USER_ID.value],
    ]),
    new Set([UNVERIFIED_BEARER]),
  );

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
    controllers: [EmailVerificationController],
    providers: [
      { provide: VerifyEmail, useValue: verifyEmail },
      { provide: ResendVerificationEmail, useValue: resend },
      { provide: REQUEST_AUTHENTICATOR, useValue: authenticator },
      // The real guard, so the real @Public and @AllowUnverified metadata is what is tested.
      { provide: APP_GUARD, useClass: AuthenticationGuard },
      { provide: APP_FILTER, useValue: new GlobalErrorFilter(logger) },
    ],
  }).compile();
  const created = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  await created.getHttpAdapter().getInstance().ready();
  app = created;

  function post(
    url: string,
    options: { payload?: Record<string, unknown>; bearer?: string; remoteAddress?: string } = {},
  ): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = {};
    if (options.bearer !== undefined) {
      headers["authorization"] = `Bearer ${options.bearer}`;
    }
    return created.inject({
      method: "POST",
      url,
      headers,
      payload: options.payload,
      remoteAddress: options.remoteAddress,
    });
  }

  function seedUser(options: { verifiedAt?: Date } = {}): User {
    const user = User.registerWithPassword({
      id: USER_ID,
      email: EmailAddress.create("ada@example.com"),
      displayName: DisplayName.create("Ada Lovelace"),
      passwordHash: PasswordHash.create("$argon2id$fake$ada"),
      securityStamp: "stamp",
      now: T0,
    });
    if (options.verifiedAt !== undefined) {
      user.markEmailVerified(options.verifiedAt);
    }
    store.users.set(user.id.value, user);
    return user;
  }

  let seededCount = 0;
  /** Seeds an email_verify token created `minutesAgo` minutes ago; returns its link value. */
  function seedToken(minutesAgo = 0): string {
    const issued = tokens.create();
    seededCount += 1;
    const row = ActionToken.issue({
      id: `0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e9${String(seededCount).padStart(3, "0")}`,
      userId: USER_ID,
      purpose: EMAIL_VERIFY,
      tokenHash: issued.hash,
      requestedIp: "203.0.113.7",
      now: new Date(T0.getTime() - minutesAgo * MS_PER_MINUTE),
    });
    store.actionTokens.set(row.id, row);
    return issued.value;
  }

  function storedUser(): User {
    const user = store.users.get(USER_ID.value);
    if (user === undefined) {
      throw new Error("expected the user to be stored");
    }
    return user;
  }

  return { store, post, seedUser, seedToken, storedUser };
}

describe("EmailVerificationController verify", () => {
  it("answers 200 with only email_verified_at, set to the clock's now, and verifies the user", async () => {
    const { post, seedUser, seedToken, storedUser } = await setup();
    seedUser();
    const token = seedToken();

    const response = await post("/auth/email/verify", { payload: { token } });

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual({ email_verified_at: T0.toISOString() });
    expect(storedUser().emailVerifiedAt?.toISOString()).toBe(T0.toISOString());
  });

  it("never signs the user in: no Set-Cookie header and no access token", async () => {
    const { post, seedUser, seedToken } = await setup();
    seedUser();
    const token = seedToken();

    const response = await post("/auth/email/verify", { payload: { token } });

    expect(response.statusCode).toBe(200);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(Object.keys(bodyOf(response))).toEqual(["email_verified_at"]);
    expect(response.body).not.toContain("access_token");
  });

  it("works without an Authorization header, because the route is public", async () => {
    const { post, seedUser, seedToken } = await setup();
    seedUser();
    const token = seedToken();

    const response = await post("/auth/email/verify", { payload: { token } });

    expect(response.statusCode).toBe(200);
  });

  it("answers an unknown token with 400 VF_TOKEN_INVALID and does not echo the token", async () => {
    const { post, seedUser } = await setup();
    seedUser();
    const unknown = "never-issued-token-value";

    const response = await post("/auth/email/verify", { payload: { token: unknown } });

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)["code"]).toBe("VF_TOKEN_INVALID");
    expect(response.body).not.toContain(unknown);
  });

  it("refuses an unknown body field with 400 VF_VALIDATION_FAILED and verifies nobody", async () => {
    const { post, seedUser, seedToken, storedUser } = await setup();
    seedUser();
    const token = seedToken();

    const response = await post("/auth/email/verify", { payload: { token, is_admin: true } });

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    expect(storedUser().emailVerifiedAt).toBeNull();
  });

  it("refuses a missing token with 400 VF_VALIDATION_FAILED", async () => {
    const { post } = await setup();

    const response = await post("/auth/email/verify", { payload: {} });

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
  });

  it("refuses a non-string token with 400 VF_VALIDATION_FAILED", async () => {
    const { post } = await setup();

    for (const token of [123, null, ["a"], { value: "a" }]) {
      const response = await post("/auth/email/verify", { payload: { token } });
      expect(response.statusCode).toBe(400);
      expect(bodyOf(response)["code"]).toBe("VF_VALIDATION_FAILED");
    }
  });
});

describe("EmailVerificationController resend", () => {
  it("answers 401 VF_UNAUTHENTICATED without a bearer token and queues nothing", async () => {
    const { post, store, seedUser } = await setup();
    seedUser();

    const response = await post("/auth/email/resend");

    expect(response.statusCode).toBe(401);
    expect(bodyOf(response)["code"]).toBe("VF_UNAUTHENTICATED");
    expect(store.emailOutbox).toHaveLength(0);
    expect(store.actionTokens.size).toBe(0);
  });

  it("answers 202 with an empty body for an unverified user and queues one more email", async () => {
    const { post, store, seedUser, seedToken } = await setup();
    seedUser();
    seedToken(10);

    const response = await post("/auth/email/resend", {
      bearer: UNVERIFIED_BEARER,
      remoteAddress: "203.0.113.9",
    });

    expect(response.statusCode).toBe(202);
    expect(response.body).toBe("");
    expect(store.emailOutbox).toHaveLength(1);
    expect(store.emailOutbox[0]?.toEmail.value).toBe("ada@example.com");
    expect(store.actionTokens.size).toBe(2);
    // The controller passes the principal's user ID and the request's ip to the use case.
    const newToken = [...store.actionTokens.values()].find((row) => row.usedAt === null);
    expect(newToken?.purpose.value).toBe("email_verify");
    expect(newToken?.userId.value).toBe(USER_ID.value);
    expect(newToken?.requestedIp).toBe("203.0.113.9");
  });

  it("answers 409 VF_ALREADY_VERIFIED for a verified user and queues nothing", async () => {
    const { post, store, seedUser } = await setup();
    seedUser({ verifiedAt: T0 });

    const response = await post("/auth/email/resend", { bearer: VERIFIED_BEARER });

    expect(response.statusCode).toBe(409);
    expect(bodyOf(response)["code"]).toBe("VF_ALREADY_VERIFIED");
    expect(store.emailOutbox).toHaveLength(0);
  });

  it("answers 429 VF_RATE_LIMITED after the signup token and two resends within the hour", async () => {
    const { post, store, seedUser, seedToken } = await setup();
    seedUser();
    seedToken(30); // the token issued at signup
    seedToken(20); // two earlier resends
    seedToken(10);

    const response = await post("/auth/email/resend", { bearer: UNVERIFIED_BEARER });

    expect(response.statusCode).toBe(429);
    expect(bodyOf(response)["code"]).toBe("VF_RATE_LIMITED");
    expect(store.emailOutbox).toHaveLength(0);
    expect(store.actionTokens.size).toBe(3);
  });
});

describe("EmailVerificationController metadata", () => {
  function handler(name: "verify" | "resend"): object {
    const method: unknown = Reflect.get(EmailVerificationController.prototype, name);
    if (typeof method !== "function") {
      throw new Error(`expected a ${name} handler`);
    }
    return method;
  }

  it("marks verify public and leaves resend authenticated", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler("verify"))).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler("resend"))).toBeUndefined();
  });

  it("lets resend accept an unverified user", () => {
    expect(Reflect.getMetadata(ALLOW_UNVERIFIED_KEY, handler("resend"))).toBe(true);
  });

  it("is not public at class level, so a new route stays closed by default", () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, EmailVerificationController)).toBeUndefined();
  });
});
