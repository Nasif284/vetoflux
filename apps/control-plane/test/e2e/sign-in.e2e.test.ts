import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { open } from "@vetoflux/crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { UserId } from "../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import { REFRESH_TOKEN_LIFETIME_DAYS } from "../../src/modules/identity/domain/entities/refresh-token.entity.ts";
import { keyBytes } from "../../src/shared/infrastructure/config/control-plane-config.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp, type TestAppBuilder } from "../builders/test-app.builder.ts";
import { InMemoryMembershipRepository } from "../fakes/identity/repositories/in-memory-membership.repository.ts";
import { FakeGoogleIdentity } from "../fakes/identity/services/fake-google-identity.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { SignInFixturesModule } from "./fixtures/sign-in.fixtures.ts";

type InjectResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

const DASHBOARD_ORIGIN = "http://localhost:5173";
const PASSWORD = "correct-horse-battery-staple";
const REFRESH_COOKIE = "__Secure-vf_rt";
const STATE_COOKIE = "__Secure-vf_oauth";
const NONCE_BYTES = 12;
const WORKSPACE_A = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
const WORKSPACE_B = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8b02";
const WORKSPACE_C = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8c03";

interface ErrorBody {
  code: string;
  request_id: string;
}

interface SessionBody {
  user: { id: string; email: string; display_name: string; email_verified_at: string | null };
  access_token: string;
  token_type: string;
  expires_in: number;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function newEmail(): string {
  return `user-${randomUUID()}@example.com`;
}

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

function setCookieLines(response: InjectResponse): string[] {
  const header = response.headers["set-cookie"];
  if (header === undefined) {
    return [];
  }
  return Array.isArray(header) ? header : [header];
}

function setCookieLine(response: InjectResponse, name: string): string | undefined {
  return setCookieLines(response).find((line) => line.startsWith(`${name}=`));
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

function locationOf(response: InjectResponse): string {
  const location = response.headers["location"];
  if (typeof location !== "string") {
    throw new Error("test setup: response has no Location header");
  }
  return location;
}

// Both public IDs and database IDs name the same user; the guard layer uses the database UUID.
function uuidOfPublicId(publicId: string): string {
  const hex = publicId.replace(/^usr_/, "");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function workspaceRoute(workspaceId: string): string {
  return `/api/v1/workspaces/ws_${workspaceId}/agents`;
}

async function signUp(
  app: NestFastifyApplication,
  email: string,
): Promise<{ session: SessionBody; refreshToken: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/signup",
    payload: { email, password: PASSWORD, display_name: "Test User" },
  });
  expect(response.statusCode).toBe(201);
  return {
    session: response.json<SessionBody>(),
    refreshToken: cookieValue(response, REFRESH_COOKIE),
  };
}

function login(app: NestFastifyApplication, email: string, password = PASSWORD) {
  return app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
}

function refresh(app: NestFastifyApplication, refreshToken: string, origin = DASHBOARD_ORIGIN) {
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/refresh",
    headers: { origin, cookie: `${REFRESH_COOKIE}=${refreshToken}` },
  });
}

function verifyEmail(app: NestFastifyApplication, token: string) {
  return app.inject({ method: "POST", url: "/api/v1/auth/email/verify", payload: { token } });
}

describe("sign-in e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  const apps: NestFastifyApplication[] = [];
  let admin: PrismaClient;

  function builder(): TestAppBuilder {
    return aTestApp().withConfig(config).withModules(SignInFixturesModule);
  }

  async function start(configured: TestAppBuilder): Promise<NestFastifyApplication> {
    const app = await configured.build();
    apps.push(app);
    return app;
  }

  // s4_app cannot SELECT email_outbox, so the superuser reads the queued link.
  async function readVerifyLinks(email: string): Promise<{ verifyUrl: string; token: string }[]> {
    const rows = await admin.$queryRaw<{ id: string; payloadEnc: Uint8Array }[]>`
      SELECT id::text AS "id", payload_enc AS "payloadEnc"
      FROM email_outbox
      WHERE to_email::text = ${email} AND template = 'email_verify'
      ORDER BY id`;
    return rows.map((row) => {
      const plaintext = open(
        keyBytes(config, "EMAIL_PAYLOAD_KEY"),
        {
          nonce: row.payloadEnc.subarray(0, NONCE_BYTES),
          ciphertext: row.payloadEnc.subarray(NONCE_BYTES),
        },
        new TextEncoder().encode(`${row.id}|email_verify`),
      );
      if (plaintext === null) {
        throw new Error("test setup: the outbox payload did not decrypt");
      }
      const payload = JSON.parse(new TextDecoder().decode(plaintext)) as { verify_url: string };
      const token = new URL(payload.verify_url).searchParams.get("token");
      if (token === null) {
        throw new Error("test setup: the verify link has no token");
      }
      return { verifyUrl: payload.verify_url, token };
    });
  }

  async function verifyThroughEmail(app: NestFastifyApplication, email: string): Promise<string> {
    const [link] = await readVerifyLinks(email);
    if (link === undefined) {
      throw new Error("test setup: no verification email was queued");
    }
    const response = await verifyEmail(app, link.token);
    expect(response.statusCode).toBe(200);
    return link.token;
  }

  async function verifiedUser(
    app: NestFastifyApplication,
    email: string,
  ): Promise<{ userId: string; accessToken: string }> {
    const { session } = await signUp(app, email);
    await verifyThroughEmail(app, email);
    const response = await login(app, email);
    expect(response.statusCode).toBe(200);
    return {
      userId: uuidOfPublicId(session.user.id),
      accessToken: response.json<SessionBody>().access_token,
    };
  }

  async function googleSignIn(
    app: NestFastifyApplication,
    google: FakeGoogleIdentity,
    options: { email: string; returnTo: string; code: string },
  ): Promise<{
    start: InjectResponse;
    callback: InjectResponse;
    stateCookie: string;
  }> {
    google.answerWith({
      outcome: "verified",
      profile: {
        subject: `google-${randomUUID()}`,
        email: options.email,
        emailVerified: true,
        name: "Google User",
      },
    });
    const start = await app.inject({
      method: "GET",
      url: `/api/v1/auth/google/start?return_to=${encodeURIComponent(options.returnTo)}`,
    });
    expect(start.statusCode).toBe(302);
    const state = new URL(locationOf(start)).searchParams.get("state");
    const stateCookie = cookieValue(start, STATE_COOKIE);
    const callback = await app.inject({
      method: "GET",
      url: `/api/v1/auth/google/callback?code=${options.code}&state=${encodeURIComponent(state ?? "")}`,
      headers: { cookie: `${STATE_COOKIE}=${stateCookie}` },
    });
    return { start, callback, stateCookie };
  }

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("login: wrong password and unknown email give byte-identical bodies (except request_id)", async () => {
    const app = await start(builder());
    const email = newEmail();
    await signUp(app, email);

    const wrongPassword = await login(app, email, "not-the-right-password");
    const unknownEmail = await login(app, newEmail());

    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    const strip = (response: InjectResponse): Record<string, unknown> =>
      Object.fromEntries(
        Object.entries(response.json<Record<string, unknown>>()).filter(
          ([key]) => key !== "request_id",
        ),
      );
    expect(strip(wrongPassword)).toEqual(strip(unknownEmail));
    expect(strip(wrongPassword)["code"]).toBe("VF_INVALID_CREDENTIALS");
    expect(setCookieLines(wrongPassword)).toEqual([]);
    expect(setCookieLines(unknownEmail)).toEqual([]);
  });

  it("refresh cookie has HttpOnly, Secure, SameSite=Strict, Path=/api/v1/auth and the Q6 Max-Age", async () => {
    const app = await start(builder());
    const email = newEmail();
    await signUp(app, email);

    const response = await login(app, email);

    const line = setCookieLine(response, REFRESH_COOKIE);
    expect(line).toBeDefined();
    const attributes = (line ?? "").split(";").map((part) => part.trim().toLowerCase());
    expect(attributes).toContain("httponly");
    expect(attributes).toContain("secure");
    expect(attributes).toContain("samesite=strict");
    expect(attributes).toContain("path=/api/v1/auth");
    expect(attributes).toContain(`max-age=${String(REFRESH_TOKEN_LIFETIME_DAYS * 24 * 60 * 60)}`);
    expect(attributes.some((attribute) => attribute.startsWith("domain="))).toBe(false);
  });

  it("refresh from a foreign Origin is refused", async () => {
    const app = await start(builder());
    const { refreshToken } = await signUp(app, newEmail());

    const foreign = await refresh(app, refreshToken, "https://evil.example");

    expect(foreign.statusCode).toBe(403);
    expect(foreign.json<ErrorBody>().code).toBe("VF_FORBIDDEN");
    expect(setCookieLine(foreign, REFRESH_COOKIE)).toBeUndefined();
    // Nothing was rotated, so the same cookie still works from the dashboard.
    const genuine = await refresh(app, refreshToken);
    expect(genuine.statusCode).toBe(200);
  });

  it("refresh reuse returns 401 VF_REFRESH_REUSED and clears the cookie", async () => {
    const app = await start(builder());
    const { refreshToken } = await signUp(app, newEmail());
    const rotated = await refresh(app, refreshToken);
    expect(rotated.statusCode).toBe(200);

    const reused = await refresh(app, refreshToken);

    expect(reused.statusCode).toBe(401);
    expect(reused.json<ErrorBody>().code).toBe("VF_REFRESH_REUSED");
    expect(isCleared(reused, REFRESH_COOKIE)).toBe(true);
  });

  it("google start with return_to=//evil.com returns 400 VF_VALIDATION_FAILED", async () => {
    const app = await start(builder().withGoogleIdentity(new FakeGoogleIdentity()));

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/auth/google/start?return_to=//evil.com",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().code).toBe("VF_VALIDATION_FAILED");
    expect(setCookieLine(response, STATE_COOKIE)).toBeUndefined();
  });

  it("google callback without the state cookie redirects to /login?error=VF_OAUTH_STATE_INVALID", async () => {
    const google = new FakeGoogleIdentity();
    google.answerWith({
      outcome: "verified",
      profile: { subject: "g-1", email: newEmail(), emailVerified: true, name: "G" },
    });
    const app = await start(builder().withGoogleIdentity(google));

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/auth/google/callback?code=some-code&state=some-state",
    });

    expect(response.statusCode).toBe(302);
    expect(locationOf(response)).toBe(`${DASHBOARD_ORIGIN}/login?error=VF_OAUTH_STATE_INVALID`);
    expect(setCookieLine(response, REFRESH_COOKIE)).toBeUndefined();
  });

  it("google callback redirects to the dashboard with no token in the Location URL", async () => {
    const google = new FakeGoogleIdentity();
    const withGoogle = await start(builder().withGoogleIdentity(google));

    const { callback } = await googleSignIn(withGoogle, google, {
      email: newEmail(),
      returnTo: "/w/home",
      code: "oauth-code-7",
    });

    expect(callback.statusCode).toBe(302);
    expect(locationOf(callback)).toBe(`${DASHBOARD_ORIGIN}/w/home`);
    expect(locationOf(callback).toLowerCase()).not.toContain("token");
    expect(setCookieLine(callback, REFRESH_COOKIE)).toBeDefined();
    expect(isCleared(callback, STATE_COOKIE)).toBe(true);
    // The session works: the dashboard gets its access token from /auth/refresh.
    const session = await refresh(withGoogle, cookieValue(callback, REFRESH_COOKIE));
    expect(session.statusCode).toBe(200);
    expect(session.json<SessionBody>().user.email_verified_at).not.toBeNull();
  });

  describe("workspace routes through the real authenticator and authorizer", () => {
    it("after binding identity, a fixture workspace route denies a viewer and allows an admin", async () => {
      const memberships = new InMemoryMembershipRepository();
      const app = await start(builder().withMemberships(memberships));
      const { userId, accessToken } = await verifiedUser(app, newEmail());
      memberships.add(WORKSPACE_A, UserId.create(userId), "viewer");
      memberships.add(WORKSPACE_B, UserId.create(userId), "admin");

      const asViewer = await app.inject({
        method: "GET",
        url: workspaceRoute(WORKSPACE_A),
        headers: bearer(accessToken),
      });
      const asAdmin = await app.inject({
        method: "GET",
        url: workspaceRoute(WORKSPACE_B),
        headers: bearer(accessToken),
      });
      const asStranger = await app.inject({
        method: "GET",
        url: workspaceRoute(WORKSPACE_C),
        headers: bearer(accessToken),
      });

      expect(asViewer.statusCode).toBe(403);
      expect(asViewer.json<ErrorBody>().code).toBe("VF_FORBIDDEN");
      expect(asAdmin.statusCode).toBe(200);
      expect(asStranger.statusCode).toBe(403);
      expect(asStranger.json<ErrorBody>().code).toBe("VF_FORBIDDEN");
    });

    it("without a membership override every workspace route is denied", async () => {
      const app = await start(builder());
      const { accessToken } = await verifiedUser(app, newEmail());

      const response = await app.inject({
        method: "GET",
        url: workspaceRoute(WORKSPACE_B),
        headers: bearer(accessToken),
      });

      expect(response.statusCode).toBe(403);
      expect(response.json<ErrorBody>().code).toBe("VF_FORBIDDEN");
    });
  });

  it("resend without a bearer token returns 401 VF_UNAUTHENTICATED", async () => {
    const app = await start(builder());

    const missing = await app.inject({ method: "POST", url: "/api/v1/auth/email/resend" });
    const garbage = await app.inject({
      method: "POST",
      url: "/api/v1/auth/email/resend",
      headers: bearer("not-a-real-token"),
    });

    expect(missing.statusCode).toBe(401);
    expect(missing.json<ErrorBody>().code).toBe("VF_UNAUTHENTICATED");
    expect(garbage.statusCode).toBe(401);
    expect(garbage.json<ErrorBody>().code).toBe("VF_UNAUTHENTICATED");
  });

  it("log scan: after a full signup, login, refresh, verify and Google flow, no captured log line contains the password, any token, the OAuth code or a cookie value", async () => {
    const logs = new CapturedLogDestination();
    const google = new FakeGoogleIdentity();
    const app = await start(builder().withLogDestination(logs).withGoogleIdentity(google));
    const email = newEmail();
    const oauthCode = `oauth-code-${randomUUID()}`;
    const secrets: string[] = [PASSWORD, oauthCode];

    const signedUp = await signUp(app, email);
    secrets.push(signedUp.session.access_token, signedUp.refreshToken);
    secrets.push(await verifyThroughEmail(app, email));
    const loggedIn = await login(app, email);
    secrets.push(loggedIn.json<SessionBody>().access_token, cookieValue(loggedIn, REFRESH_COOKIE));
    const refreshed = await refresh(app, cookieValue(loggedIn, REFRESH_COOKIE));
    secrets.push(
      refreshed.json<SessionBody>().access_token,
      cookieValue(refreshed, REFRESH_COOKIE),
    );
    const viaGoogle = await googleSignIn(app, google, {
      email: newEmail(),
      returnTo: "/",
      code: oauthCode,
    });
    secrets.push(viaGoogle.stateCookie, cookieValue(viaGoogle.callback, REFRESH_COOKIE));

    const captured = logs.lines().join("\n");
    expect(logs.lines().length).toBeGreaterThan(0);
    for (const secret of secrets) {
      expect(captured).not.toContain(secret);
    }
  });

  describe("email verification gate", () => {
    it("happy path: signup → verify → login → refresh → logout", async () => {
      const app = await start(builder());
      const email = newEmail();

      const { session, refreshToken } = await signUp(app, email);
      expect(session.token_type).toBe("Bearer");
      expect(session.user.email).toBe(email);
      expect(session.user.email_verified_at).toBeNull();

      const links = await readVerifyLinks(email);
      expect(links).toHaveLength(1);
      expect(links[0]?.verifyUrl.startsWith(`${DASHBOARD_ORIGIN}/verify-email?token=`)).toBe(true);
      const verified = await verifyEmail(app, links[0]?.token ?? "");
      expect(verified.statusCode).toBe(200);
      expect(verified.json<{ email_verified_at: string }>().email_verified_at).toBeTypeOf("string");
      expect(setCookieLines(verified)).toEqual([]);

      const loggedIn = await login(app, email);
      expect(loggedIn.statusCode).toBe(200);
      expect(loggedIn.json<SessionBody>().user.email_verified_at).not.toBeNull();
      const loginCookie = cookieValue(loggedIn, REFRESH_COOKIE);
      expect(loginCookie).not.toBe(refreshToken);

      const refreshed = await refresh(app, loginCookie);
      expect(refreshed.statusCode).toBe(200);
      const refreshedCookie = cookieValue(refreshed, REFRESH_COOKIE);
      expect(refreshedCookie).not.toBe(loginCookie);

      const loggedOut = await app.inject({
        method: "POST",
        url: "/api/v1/auth/logout",
        headers: { origin: DASHBOARD_ORIGIN, cookie: `${REFRESH_COOKIE}=${refreshedCookie}` },
      });
      expect(loggedOut.statusCode).toBe(204);
      expect(isCleared(loggedOut, REFRESH_COOKIE)).toBe(true);
      const afterLogout = await refresh(app, refreshedCookie);
      expect(afterLogout.statusCode).toBe(401);
    });

    it("after signup, a fixture route without @AllowUnverified returns 403 VF_EMAIL_NOT_VERIFIED; resend works", async () => {
      const app = await start(builder());
      const email = newEmail();
      const { session } = await signUp(app, email);

      const blocked = await app.inject({
        method: "GET",
        url: "/api/v1/verified-only/ping",
        headers: bearer(session.access_token),
      });
      const resent = await app.inject({
        method: "POST",
        url: "/api/v1/auth/email/resend",
        headers: bearer(session.access_token),
      });

      expect(blocked.statusCode).toBe(403);
      expect(blocked.json<ErrorBody>().code).toBe("VF_EMAIL_NOT_VERIFIED");
      expect(resent.statusCode).toBe(202);
      expect(await readVerifyLinks(email)).toHaveLength(2);
    });

    it("after verifying, refresh gives a token that passes the same fixture route, with no new sign-in", async () => {
      const app = await start(builder());
      const email = newEmail();
      const { session, refreshToken } = await signUp(app, email);
      await verifyThroughEmail(app, email);

      const refreshed = await refresh(app, refreshToken);
      expect(refreshed.statusCode).toBe(200);
      const fresh = refreshed.json<SessionBody>().access_token;

      const withFresh = await app.inject({
        method: "GET",
        url: "/api/v1/verified-only/ping",
        headers: bearer(fresh),
      });
      const withOld = await app.inject({
        method: "GET",
        url: "/api/v1/verified-only/ping",
        headers: bearer(session.access_token),
      });

      expect(withFresh.statusCode).toBe(200);
      // The signup token keeps its restricted claim until it expires: stale in the safe direction.
      expect(withOld.statusCode).toBe(403);
      expect(withOld.json<ErrorBody>().code).toBe("VF_EMAIL_NOT_VERIFIED");
    });
  });
});
