import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp, type TestAppBuilder } from "../builders/test-app.builder.ts";
import { FakeGoogleIdentity } from "../fakes/identity/services/fake-google-identity.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import {
  type IErrorBody,
  type InjectResponse,
  newEmail,
  PASSWORD,
  WorkspaceWorld,
} from "./fixtures/workspace-e2e.fixtures.ts";

const DASHBOARD_ORIGIN = "http://localhost:5173";
const NEW_PASSWORD = "a-brand-new-reset-password";
const REFRESH_COOKIE = "__Secure-vf_rt";
const STATE_COOKIE = "__Secure-vf_oauth";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function setCookieLine(response: InjectResponse, name: string): string | undefined {
  const header = response.headers["set-cookie"];
  const lines = header === undefined ? [] : Array.isArray(header) ? header : [header];
  return lines.find((line) => line.startsWith(`${name}=`));
}

function cookieValue(response: InjectResponse, name: string): string {
  const line = setCookieLine(response, name);
  if (line === undefined) {
    throw new Error(`test setup: response sets no cookie ${name}`);
  }
  return line.slice(name.length + 1).split(";")[0] ?? "";
}

function isCleared(response: InjectResponse, name: string): boolean {
  const line = setCookieLine(response, name);
  return (
    line !== undefined &&
    line.startsWith(`${name}=;`) &&
    /max-age=0|expires=thu, 01 jan 1970/i.test(line)
  );
}

function errorCodeOf(response: InjectResponse): string {
  return response.json<IErrorBody>().error.code;
}

function withoutRequestId(response: InjectResponse): string {
  return response.body.replace(/"requestId":"[^"]*"/, "");
}

describe("password reset e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app"), DASHBOARD_ORIGIN })
    .build();
  const apps: NestFastifyApplication[] = [];
  let admin: PrismaClient;

  async function start(configured: TestAppBuilder = aTestApp()): Promise<WorkspaceWorld> {
    const app = await configured.withConfig(config).build();
    apps.push(app);
    return new WorkspaceWorld(app, admin, config);
  }

  function forgot(world: WorkspaceWorld, email: string): Promise<InjectResponse> {
    return world.app.inject({
      method: "POST",
      url: "/api/v1/auth/password/forgot",
      payload: { email },
    });
  }

  function reset(
    world: WorkspaceWorld,
    token: string,
    options: { password?: string; cookie?: string } = {},
  ): Promise<InjectResponse> {
    return world.app.inject({
      method: "POST",
      url: "/api/v1/auth/password/reset",
      headers:
        options.cookie === undefined ? {} : { cookie: `${REFRESH_COOKIE}=${options.cookie}` },
      payload: { token, password: options.password ?? NEW_PASSWORD },
    });
  }

  function login(world: WorkspaceWorld, email: string, password: string): Promise<InjectResponse> {
    return world.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email, password },
    });
  }

  function refresh(world: WorkspaceWorld, cookie: string): Promise<InjectResponse> {
    return world.app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      headers: { origin: DASHBOARD_ORIGIN, cookie: `${REFRESH_COOKIE}=${cookie}` },
    });
  }

  async function resetLink(world: WorkspaceWorld, email: string): Promise<string> {
    const payload = await world.newestEmail(email, "password_reset");
    const link = payload["reset_url"];
    if (link === undefined) {
      throw new Error("test setup: the reset email has no reset_url");
    }
    return link;
  }

  function tokenOf(link: string): string {
    const token = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
    if (token === null) {
      throw new Error("test setup: the reset link has no token");
    }
    return token;
  }

  async function googleOnlyUser(world: WorkspaceWorld, google: FakeGoogleIdentity) {
    const email = newEmail();
    google.answerWith({
      outcome: "verified",
      profile: { subject: `google-${randomUUID()}`, email, emailVerified: true, name: "G User" },
    });
    const started = await world.app.inject({
      method: "GET",
      url: "/api/v1/auth/google/start?returnTo=%2F",
    });
    const state = new URL(String(started.headers["location"])).searchParams.get("state");
    const callback = await world.app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=code-1&state=${encodeURIComponent(state ?? "")}`,
      headers: { cookie: `${STATE_COOKIE}=${cookieValue(started, STATE_COOKIE)}` },
    });
    expect(callback.statusCode).toBe(302);
    return email;
  }

  async function lock(email: string): Promise<void> {
    await admin.$executeRaw`
      UPDATE users SET failed_login_count = 10, locked_until = now() + interval '1 hour'
      WHERE email = ${email}::citext`;
  }

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("forgot for an existing, an unknown, a Google-only and a locked email gives byte-identical responses", async () => {
    const google = new FakeGoogleIdentity();
    const world = await start(aTestApp().withGoogleIdentity(google));
    const existing = (await world.signUp()).email;
    const locked = (await world.signUp()).email;
    await lock(locked);
    const googleOnly = await googleOnlyUser(world, google);

    const responses = await Promise.all(
      [existing, newEmail(), googleOnly, locked].map((email) => forgot(world, email)),
    );

    for (const response of responses) {
      expect(response.statusCode).toBe(202);
      expect(response.body).toBe(responses[0]?.body);
      expect(setCookieLine(response, REFRESH_COOKIE)).toBeUndefined();
    }
    expect(responses[0]?.json()).toEqual({
      statusCode: 202,
      message: "If an account exists for this email, a reset link is on its way.",
      data: null,
    });
  });

  it("the 4th forgot for one unknown email answers 429 with Retry-After, same as for an existing email", async () => {
    const world = await start();
    const existing = (await world.signUp()).email;
    const unknown = newEmail();

    const answers: InjectResponse[] = [];
    for (const email of [unknown, existing]) {
      for (let n = 0; n < 3; n += 1) {
        expect((await forgot(world, email)).statusCode).toBe(202);
      }
      answers.push(await forgot(world, email));
    }

    for (const response of answers) {
      expect(response.statusCode).toBe(429);
      expect(errorCodeOf(response)).toBe("VF_RATE_LIMITED");
      const retryAfter = Number(response.headers["retry-after"]);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(3600);
    }
    expect(withoutRequestId(answers[0] as InjectResponse)).toBe(
      withoutRequestId(answers[1] as InjectResponse),
    );
  });

  it("happy path: forgot → read the link from the outbox → reset → old password 401, new password 200", async () => {
    const world = await start();
    const { email } = await world.signUp();

    expect((await forgot(world, email)).statusCode).toBe(202);
    const link = await resetLink(world, email);
    expect(link.startsWith(`${DASHBOARD_ORIGIN}/reset-password#token=`)).toBe(true);
    const response = await reset(world, tokenOf(link));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      statusCode: 200,
      message: "Password changed. You were signed out everywhere.",
      data: null,
    });
    const oldPassword = await login(world, email, PASSWORD);
    expect(oldPassword.statusCode).toBe(401);
    expect(errorCodeOf(oldPassword)).toBe("VF_INVALID_CREDENTIALS");
    expect((await login(world, email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("reset with a used link answers 400 VF_TOKEN_INVALID, with the same body as junk", async () => {
    const world = await start();
    const { email } = await world.signUp();
    await forgot(world, email);
    const token = tokenOf(await resetLink(world, email));
    expect((await reset(world, token)).statusCode).toBe(200);

    const used = await reset(world, token, { password: "yet-another-password-1" });
    const junk = await reset(world, "junk-token", { password: "yet-another-password-1" });

    expect(used.statusCode).toBe(400);
    expect(errorCodeOf(used)).toBe("VF_TOKEN_INVALID");
    expect(withoutRequestId(used)).toBe(withoutRequestId(junk));
    expect((await login(world, email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("a newer link supersedes the older one", async () => {
    const world = await start();
    const { email } = await world.signUp();
    await forgot(world, email);
    const older = tokenOf(await resetLink(world, email));
    await forgot(world, email);
    const newer = tokenOf(await resetLink(world, email));

    const first = await reset(world, older);

    expect(first.statusCode).toBe(400);
    expect(errorCodeOf(first)).toBe("VF_TOKEN_INVALID");
    expect((await reset(world, newer)).statusCode).toBe(200);
  });

  it("after a reset, the old refresh cookie answers 401 and the reset response clears the cookie", async () => {
    const world = await start();
    const { email } = await world.signUp();
    const signedIn = await login(world, email, PASSWORD);
    const oldCookie = cookieValue(signedIn, REFRESH_COOKIE);
    await forgot(world, email);

    const response = await reset(world, tokenOf(await resetLink(world, email)), {
      cookie: oldCookie,
    });

    expect(response.statusCode).toBe(200);
    expect(isCleared(response, REFRESH_COOKIE)).toBe(true);
    const afterReset = await refresh(world, oldCookie);
    expect(afterReset.statusCode).toBe(401);
    expect(errorCodeOf(afterReset)).toBe("VF_REFRESH_REUSED");
    const live = await admin.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS "count" FROM refresh_tokens r JOIN users u ON u.id = r.user_id
      WHERE u.email = ${email}::citext AND r.revoked_at IS NULL`;
    expect(Number(live[0]?.count)).toBe(0);
  });

  it("a locked account can sign in right after a reset", async () => {
    const world = await start();
    const { email } = await world.signUp();
    await lock(email);
    const whileLocked = await login(world, email, PASSWORD);
    expect(whileLocked.statusCode).toBe(423);
    await forgot(world, email);

    expect((await reset(world, tokenOf(await resetLink(world, email)))).statusCode).toBe(200);

    expect((await login(world, email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("log scan: after forgot, reset and PATCH /me, no captured log line contains the token, the link, the old or new password, or a cookie value", async () => {
    const logs = new CapturedLogDestination();
    const world = await start(aTestApp().withLogDestination(logs));
    const user = await world.signUp();
    const signedIn = await login(world, user.email, PASSWORD);
    const cookie = cookieValue(signedIn, REFRESH_COOKIE);
    await forgot(world, user.email);
    const link = await resetLink(world, user.email);
    const token = tokenOf(link);
    expect((await reset(world, token, { cookie })).statusCode).toBe(200);
    await reset(world, token, { cookie });
    const relogged = await login(world, user.email, NEW_PASSWORD);
    const me = await world.request(
      { ...user, accessToken: relogged.json<{ data: { accessToken: string } }>().data.accessToken },
      "GET",
      "/me",
    );
    const version = me.json<{ data: { user: { version: number } } }>().data.user.version;
    const patched = await world.request(
      { ...user, accessToken: relogged.json<{ data: { accessToken: string } }>().data.accessToken },
      "PATCH",
      "/me",
      { payload: { displayName: "Renamed User", version } },
    );
    expect(patched.statusCode).toBe(200);

    const captured = logs.lines().join("\n");
    expect(logs.lines().length).toBeGreaterThan(0);
    for (const value of [token, link, encodeURIComponent(token), PASSWORD, NEW_PASSWORD, cookie]) {
      expect(captured).not.toContain(value);
    }
  });
});
