// Tests for spec s4-sign-in step 25 (§4.9 wiring, §9 threat notes, HTTP test 12): CORS, request
// logging and proxy trust, on an in-memory app built with the same two functions production uses.
import "reflect-metadata";
import { Controller, Get, Param, Req } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import type { FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { AuthModule } from "../../auth/auth.module.ts";
import { Public } from "../../auth/public.decorator.ts";
import { AuthenticateAccessToken } from "../../modules/identity/application/use-cases/authenticate-access-token.ts";
import { AuthorizeWorkspaceAction } from "../../modules/identity/application/use-cases/authorize-workspace-action.ts";
import { RefreshSession } from "../../modules/identity/application/use-cases/refresh-session.ts";
import { ResendVerificationEmail } from "../../modules/identity/application/use-cases/resend-verification-email.ts";
import { SignInWithPassword } from "../../modules/identity/application/use-cases/sign-in-with-password.ts";
import { SignOut } from "../../modules/identity/application/use-cases/sign-out.ts";
import { SignUp } from "../../modules/identity/application/use-cases/sign-up.ts";
import { StartSession } from "../../modules/identity/application/use-cases/start-session.ts";
import { VerifyEmail } from "../../modules/identity/application/use-cases/verify-email.ts";
import { AuthController } from "../../modules/identity/interface/http/auth.controller.ts";
import {
  AUTH_HTTP_CONFIG,
  REFRESH_SESSION,
  RESEND_VERIFICATION_EMAIL,
  SIGN_IN_WITH_PASSWORD,
  SIGN_OUT,
  SIGN_UP,
  VERIFY_EMAIL,
} from "../../modules/identity/interface/http/identity-http.tokens.ts";
import { FakeAccessTokens } from "../../modules/identity/test/fakes/fake-access-tokens.ts";
import { FakeMembershipReader } from "../../modules/identity/test/fakes/fake-membership-reader.ts";
import { FakePasswordHasher } from "../../modules/identity/test/fakes/fake-password-hasher.ts";
import { FakeSecureTokenFactory } from "../../modules/identity/test/fakes/fake-secure-token-factory.ts";
import { FixedClock } from "../../modules/identity/test/fakes/fixed-clock.ts";
import { InMemoryIdentityDb } from "../../modules/identity/test/fakes/in-memory-identity-db.ts";
import { RecordingSecurityEventLog } from "../../modules/identity/test/fakes/recording-security-event-log.ts";
import { SequentialIdGenerator } from "../../modules/identity/test/fakes/sequential-id-generator.ts";
import { configureHttpApp, createFastifyAdapter } from "./http-app.ts";

const DASHBOARD = "http://localhost:5173";
const PASSWORD = "Valid-Pass-Phrase-42!";
const WRONG_PASSWORD = "Another-Phrase-77!";
const EMAIL = "grace.hopper@example.com";
const JSON_HEADERS = { origin: DASHBOARD, "content-type": "application/json" };

/** Two tiny public routes: one echoes the client address, one has a route parameter. */
@Controller("probe")
class ProbeController {
  @Get("ip")
  @Public()
  ip(@Req() request: FastifyRequest): { ip: string } {
    return { ip: request.ip };
  }

  @Get("item/:id")
  @Public()
  item(@Param("id") id: string): { id: string } {
    return { id };
  }
}

interface Built {
  app: NestFastifyApplication;
  db: InMemoryIdentityDb;
  lines: () => Record<string, unknown>[];
  rawText: () => string;
}

const open: NestFastifyApplication[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.close()));
});

async function build(options: { trustedProxies?: readonly string[] } = {}): Promise<Built> {
  const db = new InMemoryIdentityDb();
  const hasher = new FakePasswordHasher();
  const tokens = new FakeSecureTokenFactory();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock(new Date("2026-12-04T10:00:00.000Z"));
  const accessTokens = new FakeAccessTokens();
  const events = new RecordingSecurityEventLog();
  const startSession = new StartSession({ tokens, ids, accessTokens });

  const written: string[] = [];
  const logger = createLogger({
    service: "control-plane-test",
    level: "info",
    destination: { write: (line: string) => void written.push(line) },
  });

  const moduleRef = await Test.createTestingModule({
    imports: [
      AuthModule.register({
        authenticateAccessToken: new AuthenticateAccessToken({ verifier: accessTokens, clock }),
        authorizeWorkspaceAction: new AuthorizeWorkspaceAction({
          memberships: new FakeMembershipReader(),
          events,
        }),
      }),
    ],
    controllers: [AuthController, ProbeController],
    providers: [
      { provide: AUTH_HTTP_CONFIG, useValue: { dashboardOrigin: DASHBOARD } },
      {
        provide: SIGN_UP,
        useValue: new SignUp({
          db,
          hasher,
          tokens,
          ids,
          clock,
          startSession,
          dashboardOrigin: DASHBOARD,
        }),
      },
      {
        provide: SIGN_IN_WITH_PASSWORD,
        useValue: new SignInWithPassword({ db, hasher, clock, startSession, events }),
      },
      {
        provide: REFRESH_SESSION,
        useValue: new RefreshSession({ db, tokens, ids, clock, accessTokens, events }),
      },
      { provide: SIGN_OUT, useValue: new SignOut({ db, tokens, clock }) },
      { provide: VERIFY_EMAIL, useValue: new VerifyEmail({ db, tokens, clock }) },
      {
        provide: RESEND_VERIFICATION_EMAIL,
        useValue: new ResendVerificationEmail({
          db,
          tokens,
          ids,
          clock,
          dashboardOrigin: DASHBOARD,
        }),
      },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createFastifyAdapter({ logger, trustedProxies: options.trustedProxies }),
  );
  await configureHttpApp(app, { logger, dashboardOrigin: DASHBOARD });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  open.push(app);

  return {
    app,
    db,
    lines: () => written.map((line) => JSON.parse(line) as Record<string, unknown>),
    rawText: () => written.join("\n"),
  };
}

describe("CORS", () => {
  it("answers a preflight from the dashboard origin with credentials allowed", async () => {
    const { app } = await build();
    const response = await app.inject({
      method: "OPTIONS",
      url: "/api/v1/auth/login",
      headers: { origin: DASHBOARD, "access-control-request-method": "POST" },
    });
    expect(response.headers["access-control-allow-origin"]).toBe(DASHBOARD);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("gives a foreign origin no CORS permission on a preflight", async () => {
    const { app } = await build();
    const response = await app.inject({
      method: "OPTIONS",
      url: "/api/v1/auth/login",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("gives a foreign origin no CORS permission on a normal response", async () => {
    const { app } = await build();
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/probe/ip",
      headers: { origin: "https://evil.example" },
    });
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows the dashboard origin on a normal response too", async () => {
    const { app } = await build();
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/probe/ip",
      headers: { origin: DASHBOARD },
    });
    expect(response.headers["access-control-allow-origin"]).toBe(DASHBOARD);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });
});

describe("request logging", () => {
  it("logs request lines with the route pattern, and never the query string or a raw path value", async () => {
    const { app, lines, rawText } = await build();
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/probe/item/abc-123?token=secret-abc",
    });
    expect(response.statusCode).toBe(200);

    const requestLines = lines().filter(
      (line) => line["msg"] === "incoming request" || line["msg"] === "request completed",
    );
    expect(requestLines.map((line) => line["msg"])).toEqual([
      "incoming request",
      "request completed",
    ]);
    // Fastify writes `req` on "incoming request" only; "request completed" has `res` and
    // `responseTime`, linked by request_id (developer's decision, 4 Dec 2026).
    const [incoming, completed] = requestLines;
    expect(JSON.stringify(incoming?.["req"])).toContain("/api/v1/probe/item/:id");
    expect(completed?.["request_id"]).toBe(incoming?.["request_id"]);
    expect(rawText()).not.toContain("secret-abc");
    expect(rawText()).not.toContain("token=");
    expect(rawText()).not.toContain("abc-123");
  });

  it("logs only the method and route in req, and only statusCode in res (no headers, host or address)", async () => {
    const { app, lines, rawText } = await build();
    await app.inject({
      method: "GET",
      url: "/api/v1/probe/ip",
      headers: { authorization: "Bearer should-not-be-logged", "user-agent": "agent-xyz" },
    });

    const incoming = lines().find((line) => line["msg"] === "incoming request");
    const completed = lines().find((line) => line["msg"] === "request completed");
    expect(incoming).toBeDefined();
    expect(completed).toBeDefined();
    expect(completed?.["request_id"]).toBe(incoming?.["request_id"]);
    const req = incoming?.["req"] as Record<string, unknown>;
    const res = completed?.["res"] as Record<string, unknown>;
    expect(Object.keys(req).sort()).toEqual(["method", "route"]);
    expect(req).toHaveProperty("method", "GET");
    expect(req).toHaveProperty("route", "/api/v1/probe/ip");
    for (const forbidden of ["headers", "host", "remoteAddress", "remotePort", "hostname"]) {
      expect(req).not.toHaveProperty(forbidden);
    }
    expect(Object.keys(res)).toEqual(["statusCode"]);
    expect(res["statusCode"]).toBe(200);
    expect(rawText()).not.toContain("should-not-be-logged");
    expect(rawText()).not.toContain("agent-xyz");
  });

  it("labels request lines request_id, equal to the request_id of an error response", async () => {
    const { app, lines } = await build();
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      headers: JSON_HEADERS,
      payload: { email: "nobody@example.com", password: PASSWORD },
    });
    expect(response.statusCode).toBe(401);
    const requestId = response.json<{ request_id: string }>().request_id;

    const matching = lines().filter((line) => line["request_id"] === requestId);
    expect(matching.map((line) => line["msg"])).toEqual(
      expect.arrayContaining(["incoming request", "request completed"]),
    );
    for (const line of lines()) {
      expect(line).not.toHaveProperty("reqId");
    }
  });

  it("writes no email and no password to the log lines for sign-up and login (spec HTTP test 12)", async () => {
    const { app, lines, rawText } = await build();
    const signUp = await app.inject({
      method: "POST",
      url: "/api/v1/auth/signup",
      headers: JSON_HEADERS,
      payload: { email: EMAIL, password: PASSWORD, display_name: "Grace" },
    });
    expect(signUp.statusCode).toBe(201);
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      headers: JSON_HEADERS,
      payload: { email: EMAIL, password: PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const wrong = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      headers: JSON_HEADERS,
      payload: { email: EMAIL, password: WRONG_PASSWORD },
    });
    expect(wrong.statusCode).toBe(401);

    // The request lines must exist, otherwise "nothing found" would prove nothing.
    expect(lines().filter((line) => line["msg"] === "request completed")).toHaveLength(3);
    expect(rawText()).not.toContain(EMAIL);
    expect(rawText()).not.toContain(PASSWORD);
    expect(rawText()).not.toContain(WRONG_PASSWORD);
    expect(rawText()).not.toContain("Grace");
    const refreshValue = /vf_refresh=([^;]+)/.exec(String(login.headers["set-cookie"]))?.[1] ?? "";
    expect(refreshValue.length).toBeGreaterThan(0);
    expect(rawText()).not.toContain(refreshValue);
    expect(rawText()).not.toContain(login.json<{ access_token: string }>().access_token);
  });
});

// Spec Q22 as changed by the developer on 4 Dec 2026: Fastify 5.12.8 refuses hop counts, so S4
// trusts X-Forwarded-For only from listed proxy addresses. app.inject connects from 127.0.0.1.
describe("trusted proxies", () => {
  const ipFor = async (trustedProxies: readonly string[] | undefined, forwardedFor: string) => {
    const { app } = await build(trustedProxies === undefined ? {} : { trustedProxies });
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/probe/ip",
      headers: { "x-forwarded-for": forwardedFor },
    });
    return response.json<{ ip: string }>().ip;
  };

  it("ignores X-Forwarded-For by default", async () => {
    expect(await ipFor(undefined, "203.0.113.9")).toBe("127.0.0.1");
  });

  it("ignores X-Forwarded-For with an empty list", async () => {
    expect(await ipFor([], "203.0.113.9")).toBe("127.0.0.1");
  });

  it("ignores X-Forwarded-For when the connection does not come from a listed proxy (a direct client cannot fake its address)", async () => {
    expect(await ipFor(["10.0.0.0/8"], "203.0.113.9")).toBe("127.0.0.1");
  });

  it("from a listed proxy takes the nearest untrusted address, not a client-planted first one", async () => {
    expect(await ipFor(["127.0.0.1"], "6.6.6.6, 203.0.113.9")).toBe("203.0.113.9");
  });

  it("walks back through every listed proxy (CloudFront then ALB)", async () => {
    expect(await ipFor(["127.0.0.1", "10.0.0.0/8"], "6.6.6.6, 203.0.113.9, 10.1.2.3")).toBe(
      "203.0.113.9",
    );
  });

  it("stores the proxy-derived address with the refresh token after sign-up", async () => {
    const { app, db } = await build({ trustedProxies: ["127.0.0.1"] });
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/signup",
      headers: { ...JSON_HEADERS, "x-forwarded-for": "6.6.6.6, 203.0.113.9" },
      payload: { email: EMAIL, password: PASSWORD, display_name: "Grace" },
    });
    expect(response.statusCode).toBe(201);
    expect(db.refreshTokens().map((token) => token.ip)).toEqual(["203.0.113.9"]);
  });
});
