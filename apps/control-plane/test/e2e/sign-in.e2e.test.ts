import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { open } from "@vetoflux/crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { UserId } from "../../src/shared/domain/value-objects/user-id.value-object.ts";
import { REFRESH_TOKEN_LIFETIME_DAYS } from "../../src/modules/identity/domain/entities/refresh-token.entity.ts";
import { keyBytes } from "../../src/shared/infrastructure/config/control-plane-config.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp, type TestAppBuilder } from "../builders/test-app.builder.ts";
import { InMemoryMembershipRepository } from "../fakes/workspaces/repositories/in-memory-membership.repository.ts";
import { FakeGoogleIdentity } from "../fakes/identity/services/fake-google-identity.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { SignInFixturesModule } from "./fixtures/sign-in.fixtures.ts";
import { dataOf } from "./fixtures/workspace-e2e.fixtures.ts";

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
  statusCode: number;
  message: string;
  error: {
    code: string;
    ruleId: string | null;
    requestId: string;
    retryable: boolean;
    details?: { field: string; rule: string }[];
  };
}

interface SessionBody {
  user: { id: string; email: string; display_name: string; email_verified_at: string };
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
  async function readSignupLinks(email: string): Promise<{ signupUrl: string; token: string }[]> {
    const rows = await admin.$queryRaw<{ id: string; payloadEnc: Uint8Array }[]>`
      SELECT id::text AS "id", payload_enc AS "payloadEnc"
      FROM email_outbox
      WHERE to_email::text = ${email} AND template = 'signup_continue'
      ORDER BY id`;
    return rows.map((row) => {
      const plaintext = open(
        keyBytes(config, "EMAIL_PAYLOAD_KEY"),
        {
          nonce: row.payloadEnc.subarray(0, NONCE_BYTES),
          ciphertext: row.payloadEnc.subarray(NONCE_BYTES),
        },
        new TextEncoder().encode(`${row.id}|signup_continue`),
      );
      if (plaintext === null) {
        throw new Error("test setup: the outbox payload did not decrypt");
      }
      const payload = JSON.parse(new TextDecoder().decode(plaintext)) as { signup_url: string };
      // The token travels in the fragment, so it never reaches a server log.
      const fragment = new URLSearchParams(new URL(payload.signup_url).hash.slice(1));
      const token = fragment.get("token");
      if (token === null) {
        throw new Error("test setup: the signup link has no token");
      }
      return { signupUrl: payload.signup_url, token };
    });
  }

  /** Creates a user through POST signup/start, the queued email and POST signup/complete. */
  async function signUp(
    app: NestFastifyApplication,
    email: string,
  ): Promise<{
    session: SessionBody;
    refreshToken: string;
    signupToken: string;
    signupUrl: string;
  }> {
    const started = await app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/start",
      payload: { email },
    });
    expect(started.statusCode).toBe(202);
    const [link] = await readSignupLinks(email);
    if (link === undefined) {
      throw new Error("test setup: no sign-up email was queued");
    }
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/complete",
      payload: { token: link.token, password: PASSWORD, display_name: "Test User" },
    });
    expect(response.statusCode).toBe(201);
    return {
      session: dataOf<SessionBody>(response),
      refreshToken: cookieValue(response, REFRESH_COOKIE),
      signupToken: link.token,
      signupUrl: link.signupUrl,
    };
  }

  async function verifiedUser(
    app: NestFastifyApplication,
    email: string,
  ): Promise<{ userId: string; accessToken: string }> {
    const { session } = await signUp(app, email);
    const response = await login(app, email);
    expect(response.statusCode).toBe(200);
    return {
      userId: uuidOfPublicId(session.user.id),
      accessToken: dataOf<SessionBody>(response).access_token,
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
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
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
    const strip = (response: InjectResponse): ErrorBody => {
      const body = response.json<ErrorBody>();
      return { ...body, error: { ...body.error, requestId: "" } };
    };
    expect(strip(wrongPassword)).toEqual(strip(unknownEmail));
    expect(strip(wrongPassword).error.code).toBe("VF_INVALID_CREDENTIALS");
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
    expect(foreign.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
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
    expect(reused.json<ErrorBody>().error.code).toBe("VF_REFRESH_REUSED");
    expect(isCleared(reused, REFRESH_COOKIE)).toBe(true);
  });

  it("google start with return_to=//evil.com returns 400 VF_VALIDATION_FAILED", async () => {
    const app = await start(builder().withGoogleIdentity(new FakeGoogleIdentity()));

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/auth/google/start?return_to=//evil.com",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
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
    expect(dataOf<SessionBody>(session).user.email_verified_at).toEqual(expect.any(String));
  });

  describe("workspace routes through the real authenticator and authorizer", () => {
    it("after binding identity, a fixture workspace route denies a viewer and allows an admin", async () => {
      const memberships = new InMemoryMembershipRepository();
      const app = await start(builder().withMemberships(memberships));
      const { userId, accessToken } = await verifiedUser(app, newEmail());
      memberships.seedRole(WORKSPACE_A, UserId.create(userId), "viewer");
      memberships.seedRole(WORKSPACE_B, UserId.create(userId), "admin");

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
      expect(asViewer.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
      expect(asAdmin.statusCode).toBe(200);
      expect(asStranger.statusCode).toBe(403);
      expect(asStranger.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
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
      expect(response.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
    });
  });

  it("log scan: after a full signup, login, refresh and Google flow, no captured log line contains the password, any token, the signup token or link, the OAuth code or a cookie value", async () => {
    const logs = new CapturedLogDestination();
    const google = new FakeGoogleIdentity();
    const app = await start(builder().withLogDestination(logs).withGoogleIdentity(google));
    const email = newEmail();
    const oauthCode = `oauth-code-${randomUUID()}`;
    const secrets: string[] = [PASSWORD, oauthCode];

    const signedUp = await signUp(app, email);
    secrets.push(signedUp.session.access_token, signedUp.refreshToken);
    secrets.push(signedUp.signupToken, signedUp.signupUrl);
    const loggedIn = await login(app, email);
    secrets.push(dataOf<SessionBody>(loggedIn).access_token, cookieValue(loggedIn, REFRESH_COOKIE));
    const refreshed = await refresh(app, cookieValue(loggedIn, REFRESH_COOKIE));
    secrets.push(
      dataOf<SessionBody>(refreshed).access_token,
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

  describe("email-first sign-up", () => {
    it("happy path: signup/start → email link → signup/complete → login → refresh → logout", async () => {
      const app = await start(builder());
      const email = newEmail();

      const { session, refreshToken, signupUrl } = await signUp(app, email);
      expect(signupUrl.startsWith(`${DASHBOARD_ORIGIN}/signup/complete#token=`)).toBe(true);
      expect(session.token_type).toBe("Bearer");
      expect(session.user.email).toBe(email);
      expect(session.user.email_verified_at).toEqual(expect.any(String));

      const loggedIn = await login(app, email);
      expect(loggedIn.statusCode).toBe(200);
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
      expect(loggedOut.statusCode).toBe(200);
      expect(isCleared(loggedOut, REFRESH_COOKIE)).toBe(true);
      const afterLogout = await refresh(app, refreshedCookie);
      expect(afterLogout.statusCode).toBe(401);
    });

    it("signup/complete with a used token returns 400 VF_TOKEN_INVALID and sets no cookie", async () => {
      const app = await start(builder());
      const { signupToken } = await signUp(app, newEmail());

      const again = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/complete",
        payload: { token: signupToken, password: PASSWORD, display_name: "Test User" },
      });

      expect(again.statusCode).toBe(400);
      expect(again.json<ErrorBody>().error.code).toBe("VF_TOKEN_INVALID");
      expect(setCookieLines(again)).toEqual([]);
    });

    it("signup/start answers a new and an existing email identically, with no cookie", async () => {
      const app = await start(builder());
      const existing = newEmail();
      await signUp(app, existing);

      const forExisting = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/start",
        payload: { email: existing },
      });
      const forNew = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/start",
        payload: { email: newEmail() },
      });

      expect(forExisting.statusCode).toBe(202);
      expect(forNew.statusCode).toBe(202);
      expect(forExisting.body).toBe(forNew.body);
      const comparableHeaders = (response: InjectResponse): Record<string, unknown> =>
        Object.fromEntries(
          Object.entries(response.headers).filter(
            ([name]) => name !== "date" && !name.includes("request-id"),
          ),
        );
      expect(comparableHeaders(forExisting)).toEqual(comparableHeaders(forNew));
      expect(setCookieLines(forExisting)).toEqual([]);
      expect(setCookieLines(forNew)).toEqual([]);
    });

    it("the squat story: an attacker starts sign-up with the victim's email, the victim completes it with their own password, and the attacker cannot sign in", async () => {
      const app = await start(builder());
      const victim = newEmail();
      const victimPassword = "the-victims-own-passphrase";
      const attackerPassword = "attacker-chosen-passphrase";

      const attackerStart = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/start",
        payload: { email: victim },
      });
      expect(attackerStart.statusCode).toBe(202);
      const [link] = await readSignupLinks(victim);
      if (link === undefined) {
        throw new Error("test setup: no sign-up email was queued");
      }
      const completed = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/complete",
        payload: { token: link.token, password: victimPassword, display_name: "Victim" },
      });
      expect(completed.statusCode).toBe(201);

      const victimLogin = await login(app, victim, victimPassword);
      expect(victimLogin.statusCode).toBe(200);
      const attackerLogin = await login(app, victim, attackerPassword);
      expect(attackerLogin.statusCode).toBe(401);
      expect(attackerLogin.json<ErrorBody>().error.code).toBe("VF_INVALID_CREDENTIALS");

      const secondStart = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/start",
        payload: { email: victim },
      });
      expect(secondStart.statusCode).toBe(202);
      expect(secondStart.body).toBe(attackerStart.body);
      const templates = await admin.$queryRaw<{ template: string }[]>`
        SELECT template FROM email_outbox WHERE to_email::text = ${victim} ORDER BY id`;
      expect(templates.map((row) => row.template).sort()).toEqual([
        "signup_continue",
        "signup_existing_account",
      ]);
      expect(await readSignupLinks(victim)).toHaveLength(1);
      const users = await admin.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM users WHERE email::text = ${victim}`;
      expect(users[0]?.count).toBe(1);
    });

    it("complete after a Google sign-in created the account returns 409 VF_CONFLICT and leaves the request unused", async () => {
      const google = new FakeGoogleIdentity();
      const app = await start(builder().withGoogleIdentity(google));
      const email = newEmail();
      const started = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/start",
        payload: { email },
      });
      expect(started.statusCode).toBe(202);
      const [link] = await readSignupLinks(email);
      if (link === undefined) {
        throw new Error("test setup: no sign-up email was queued");
      }
      const viaGoogle = await googleSignIn(app, google, {
        email,
        returnTo: "/",
        code: "oauth-code-conflict",
      });
      expect(viaGoogle.callback.statusCode).toBe(302);

      const response = await app.inject({
        method: "POST",
        url: "/api/v1/auth/signup/complete",
        payload: { token: link.token, password: PASSWORD, display_name: "Test User" },
      });

      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>().error.code).toBe("VF_CONFLICT");
      expect(setCookieLine(response, REFRESH_COOKIE)).toBeUndefined();
      const users = await admin.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM users WHERE email::text = ${email}`;
      expect(users[0]?.count).toBe(1);
      const requests = await admin.$queryRaw<{ usedAt: Date | null }[]>`
        SELECT used_at AS "usedAt" FROM signup_requests WHERE email::text = ${email}`;
      expect(requests).toHaveLength(1);
      expect(requests[0]?.usedAt).toBeNull();
    });

    it("the removed routes answer 404", async () => {
      const app = await start(builder());

      for (const url of [
        "/api/v1/auth/signup",
        "/api/v1/auth/email/verify",
        "/api/v1/auth/email/resend",
      ]) {
        const response = await app.inject({ method: "POST", url, payload: {} });
        expect(response.statusCode).toBe(404);
      }
    });
  });
});
