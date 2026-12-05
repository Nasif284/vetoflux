import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { DomainError } from "@vetoflux/errors";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryIdentityDb } from "../../test/fakes/in-memory-identity-db.ts";
import {
  buildAuthTestApp,
  DASHBOARD,
  type AuthTestApp,
} from "./test-support/build-auth-test-app.ts";

const PASSWORD = "S3cret-Value-XYZ!!";
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ERROR_KEYS = ["code", "message", "request_id", "retryable", "rule_id"];
const JSON_HEADERS = { origin: DASHBOARD, "content-type": "application/json" };

const signupBody = (email = "ada@example.com"): Record<string, unknown> => ({
  email,
  password: PASSWORD,
  display_name: "Ada",
});

// A database that fails the way a broken connection would. Its message holds a value that must
// never reach a client.
class FailingDb extends InMemoryIdentityDb {
  readonly #failure: Error;

  constructor(failure: Error) {
    super();
    this.#failure = failure;
  }

  override run<T>(): Promise<T> {
    return Promise.reject(this.#failure);
  }
}

interface ParsedCookie {
  name: string;
  value: string;
  attributes: Map<string, string>;
}

/** Reads one Set-Cookie header: "name=value; HttpOnly; Max-Age=5". Attribute names are lower-cased. */
function parseSetCookie(header: string): ParsedCookie {
  const [first = "", ...rest] = header.split(";").map((part) => part.trim());
  const equals = first.indexOf("=");
  const attributes = new Map<string, string>();
  for (const part of rest) {
    const at = part.indexOf("=");
    if (at === -1) {
      attributes.set(part.toLowerCase(), "");
    } else {
      attributes.set(part.slice(0, at).toLowerCase(), part.slice(at + 1));
    }
  }
  return { name: first.slice(0, equals), value: first.slice(equals + 1), attributes };
}

function setCookies(response: { headers: Record<string, unknown> }): ParsedCookie[] {
  const header = response.headers["set-cookie"];
  if (typeof header === "string") {
    return [parseSetCookie(header)];
  }
  if (Array.isArray(header)) {
    return (header as string[]).map(parseSetCookie);
  }
  return [];
}

function refreshCookie(response: { headers: Record<string, unknown> }): ParsedCookie | undefined {
  return setCookies(response).find((cookie) => cookie.name === "vf_refresh");
}

/** A cleared cookie has an empty value and expires now (Max-Age=0) or in the past. */
function isCleared(cookie: ParsedCookie | undefined): boolean {
  if (cookie === undefined) {
    return false;
  }
  const maxAge = cookie.attributes.get("max-age");
  const expires = cookie.attributes.get("expires");
  const expired =
    maxAge === "0" || (expires !== undefined && new Date(expires).getTime() < Date.now());
  return cookie.value === "" && expired;
}

/** Reads the one-time token out of the verification link that sign-up queued. */
function verificationTokenFrom(db: InMemoryIdentityDb): string {
  const email = db.outbox()[0];
  if (email === undefined) {
    throw new Error("no verification email was queued");
  }
  const token = new URL(email.payload.verificationUrl).searchParams.get("token");
  if (token === null) {
    throw new Error("the verification link has no token");
  }
  return token;
}

function withCookie(value: string): Record<string, string> {
  return { ...JSON_HEADERS, cookie: `vf_refresh=${value}` };
}

describe("auth HTTP controller", () => {
  let test: AuthTestApp | undefined;

  afterEach(async () => {
    await test?.app.close();
    test = undefined;
  });

  async function start(options: { db?: InMemoryIdentityDb } = {}): Promise<AuthTestApp> {
    test = await buildAuthTestApp(options);
    return test;
  }

  function post(
    app: NestFastifyApplication,
    route: string,
    body: unknown,
    headers: Record<string, string> = JSON_HEADERS,
  ): ReturnType<NestFastifyApplication["inject"]> {
    return app.inject({
      method: "POST",
      url: `/api/v1/auth/${route}`,
      headers,
      payload: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  /** Signs up the default user and returns the refresh token from the cookie. */
  async function signUp(app: NestFastifyApplication): Promise<string> {
    const response = await post(app, "signup", signupBody());
    expect(response.statusCode).toBe(201);
    const cookie = refreshCookie(response);
    expect(cookie).toBeDefined();
    return cookie?.value ?? "";
  }

  describe("CSRF defence", () => {
    const routes = ["signup", "login", "refresh", "logout"] as const;

    it.each(routes)("refuses POST /auth/%s without an Origin header", async (route) => {
      const { app, db } = await start();

      const response = await post(app, route, signupBody(), { "content-type": "application/json" });

      expect(response.statusCode).toBe(403);
      expect(response.json<{ code: string }>().code).toBe("VF_FORBIDDEN");
      expect(db.users()).toHaveLength(0);
    });

    it.each(routes)("refuses POST /auth/%s with a foreign Origin", async (route) => {
      const { app, db } = await start();

      const response = await post(app, route, signupBody(), {
        origin: "https://evil.example",
        "content-type": "application/json",
      });

      expect(response.statusCode).toBe(403);
      expect(response.json<{ code: string }>().code).toBe("VF_FORBIDDEN");
      expect(db.users()).toHaveLength(0);
    });

    it("accepts the dashboard Origin", async () => {
      const { app } = await start();

      const response = await post(app, "signup", signupBody());

      expect(response.statusCode).toBe(201);
    });

    it.each(["application/x-www-form-urlencoded", "text/plain"])(
      "refuses a %s body on signup and never runs the use case",
      async (contentType) => {
        const { app, db } = await start();

        const response = await post(
          app,
          "signup",
          "email=ada@example.com&password=S3cret-Value-XYZ!!&display_name=Ada",
          { origin: DASHBOARD, "content-type": contentType },
        );

        expect(response.statusCode).toBeGreaterThanOrEqual(400);
        expect(response.statusCode).toBeLessThan(500);
        expect(Object.keys(response.json<object>()).sort()).toEqual(ERROR_KEYS);
        expect(db.users()).toHaveLength(0);
      },
    );

    it("refuses a form content type on login", async () => {
      const { app } = await start();

      const response = await post(app, "login", "email=a@b.co&password=x", {
        origin: DASHBOARD,
        "content-type": "application/x-www-form-urlencoded",
      });

      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(response.statusCode).toBeLessThan(500);
      expect(Object.keys(response.json<object>()).sort()).toEqual(ERROR_KEYS);
    });

    it("refuses a form content type on logout and keeps the session", async () => {
      const { app, db } = await start();
      const token = await signUp(app);

      const response = await post(app, "logout", "x=1", {
        origin: DASHBOARD,
        "content-type": "application/x-www-form-urlencoded",
        cookie: `vf_refresh=${token}`,
      });

      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(response.statusCode).toBeLessThan(500);
      expect(db.refreshTokens().every((row) => row.revokedAt === null)).toBe(true);
    });

    it("refuses a form content type on refresh and does not rotate the token", async () => {
      const { app, db } = await start();
      const token = await signUp(app);

      const response = await post(app, "refresh", "x=1", {
        origin: DASHBOARD,
        "content-type": "application/x-www-form-urlencoded",
        cookie: `vf_refresh=${token}`,
      });

      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(response.statusCode).toBeLessThan(500);
      expect(db.refreshTokens()).toHaveLength(1);
    });

    it.each(["refresh", "logout"])("rejects an extra field in the %s body", async (route) => {
      const { app } = await start();
      const token = await signUp(app);

      const response = await post(app, route, { extra: 1 }, withCookie(token));

      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe("VF_VALIDATION_FAILED");
    });

    it("verifies an email without an Origin header but still requires JSON", async () => {
      const { app, db } = await start();
      await signUp(app);
      const token = verificationTokenFrom(db);

      const form = await post(app, "email/verify", `token=${token}`, {
        "content-type": "application/x-www-form-urlencoded",
      });
      const json = await post(
        app,
        "email/verify",
        { token },
        { "content-type": "application/json" },
      );

      expect(form.statusCode).toBeGreaterThanOrEqual(400);
      expect(form.statusCode).toBeLessThan(500);
      expect(json.statusCode).toBe(200);
    });
  });

  describe("input validation", () => {
    it("returns 400 VF_VALIDATION_FAILED for unknown body fields", async () => {
      const { app, db } = await start();

      const response = await post(app, "signup", { ...signupBody(), role: "admin" });

      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe("VF_VALIDATION_FAILED");
      expect(db.users()).toHaveLength(0);
    });

    it("returns 400 for a wrong type", async () => {
      const { app } = await start();

      const response = await post(app, "login", { email: 5, password: PASSWORD });

      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe("VF_VALIDATION_FAILED");
    });

    it("returns 400 for a missing field", async () => {
      const { app } = await start();

      const response = await post(app, "login", { email: "ada@example.com" });

      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe("VF_VALIDATION_FAILED");
    });

    it("returns 400 in the error shape for malformed JSON", async () => {
      const { app } = await start();

      const response = await post(app, "login", "{not json");

      expect(response.statusCode).toBe(400);
      expect(Object.keys(response.json<object>()).sort()).toEqual(ERROR_KEYS);
    });

    it("never echoes the submitted password in a validation error", async () => {
      const { app } = await start();

      const response = await post(app, "signup", { ...signupBody(), extra: PASSWORD });

      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain(PASSWORD);
    });

    it("rejects a password of 11 characters on signup", async () => {
      const { app, db } = await start();

      const response = await post(app, "signup", { ...signupBody(), password: "elevenchars" });

      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe("VF_VALIDATION_FAILED");
      expect(db.users()).toHaveLength(0);
    });

    it("returns 413 with the error shape for a body over 16 KB", async () => {
      const { app, db } = await start();

      const response = await post(app, "signup", {
        ...signupBody(),
        display_name: "a".repeat(17 * 1024),
      });

      expect(response.statusCode).toBe(413);
      expect(Object.keys(response.json<object>()).sort()).toEqual(ERROR_KEYS);
      expect(response.json<{ code: string }>().code).toBe("VF_VALIDATION_FAILED");
      expect(db.users()).toHaveLength(0);
    });
  });

  describe("error shape and request ids", () => {
    it("gives errors exactly code, message, rule_id, request_id and retryable", async () => {
      const { app } = await start();

      const response = await post(app, "login", {
        email: "nobody@example.com",
        password: PASSWORD,
      });

      expect(response.statusCode).toBe(401);
      const body = response.json<Record<string, unknown>>();
      expect(Object.keys(body).sort()).toEqual(ERROR_KEYS);
      expect(body["code"]).toBe("VF_INVALID_CREDENTIALS");
      expect(body["request_id"]).toMatch(UUID_V7);
    });

    it("uses a different request_id for every request", async () => {
      const { app } = await start();

      const first = await post(app, "login", { email: "a@example.com", password: PASSWORD });
      const second = await post(app, "login", { email: "a@example.com", password: PASSWORD });

      expect(first.json<{ request_id: string }>().request_id).not.toBe(
        second.json<{ request_id: string }>().request_id,
      );
    });

    it("ignores a request id sent by the client", async () => {
      const { app } = await start();

      const response = await post(
        app,
        "login",
        { email: "a@example.com", password: PASSWORD },
        { ...JSON_HEADERS, "x-request-id": "attacker-chosen-id" },
      );

      const requestId = response.json<{ request_id: string }>().request_id;
      expect(requestId).not.toBe("attacker-chosen-id");
      expect(requestId).toMatch(UUID_V7);
    });

    it("hides the cause of an unexpected error behind a generic 500", async () => {
      const failing = new FailingDb(new Error("db password is hunter2"));
      const { app, logLines, rawLogText } = await start({ db: failing });

      const response = await post(app, "login", { email: "ada@example.com", password: PASSWORD });

      expect(response.statusCode).toBe(500);
      const body = response.json<{ code: string }>();
      expect(body.code).toBe("VF_INTERNAL_ERROR");
      expect(Object.keys(body).sort()).toEqual(ERROR_KEYS);
      expect(response.body).not.toContain("hunter2");
      // The cause is logged for operators at error level or above, but the request's password
      // is not.
      const errorLines = logLines().filter((line) => Number(line["level"]) >= 50);
      expect(errorLines.some((line) => JSON.stringify(line).includes("hunter2"))).toBe(true);
      expect(rawLogText()).not.toContain(PASSWORD);
    });

    it("hides the message of an internal DomainError", async () => {
      const failing = new FailingDb(
        new DomainError("VF_INTERNAL_ERROR", "stored user row is invalid"),
      );
      const { app, logLines } = await start({ db: failing });

      const response = await post(app, "login", { email: "ada@example.com", password: PASSWORD });

      expect(response.statusCode).toBe(500);
      expect(response.json<{ code: string }>().code).toBe("VF_INTERNAL_ERROR");
      expect(response.body).not.toContain("stored user row is invalid");
      expect(logLines().some((line) => Number(line["level"]) >= 50)).toBe(true);
    });
  });

  describe("cache headers", () => {
    it("sends no-store on success, on errors and on 204", async () => {
      const { app } = await start();
      const token = await signUp(app);

      const responses = [
        await post(app, "login", { email: "ada@example.com", password: PASSWORD }),
        await post(app, "login", { email: "ada@example.com", password: "wrong-password-123" }),
        await post(app, "login", { email: 5 }),
        await post(app, "signup", signupBody(), { "content-type": "application/json" }),
        await post(app, "refresh", {}, withCookie("unknown-token")),
        await post(app, "logout", {}, withCookie(token)),
        await post(
          app,
          "email/verify",
          { token: "unknown" },
          { "content-type": "application/json" },
        ),
      ];

      expect(responses.map((response) => response.statusCode)).toEqual([
        200, 401, 400, 403, 401, 204, 400,
      ]);
      for (const response of responses) {
        expect(response.headers["cache-control"]).toBe("no-store");
        expect(response.headers["pragma"]).toBe("no-cache");
      }
    });

    it("sends no-store on a 413 and on a refused content type", async () => {
      const { app } = await start();

      const tooBig = await post(app, "signup", {
        ...signupBody(),
        display_name: "a".repeat(20000),
      });
      const form = await post(app, "signup", "a=b", {
        origin: DASHBOARD,
        "content-type": "application/x-www-form-urlencoded",
      });

      for (const response of [tooBig, form]) {
        expect(response.headers["cache-control"]).toBe("no-store");
        expect(response.headers["pragma"]).toBe("no-cache");
      }
    });
  });

  describe("signup", () => {
    it("creates the account, signs in and sets the refresh cookie", async () => {
      const { app } = await start();

      const response = await post(app, "signup", signupBody());

      expect(response.statusCode).toBe(201);
      const body = response.json<Record<string, unknown>>();
      expect(body["token_type"]).toBe("Bearer");
      expect(body["expires_in"]).toBe(900);
      expect(typeof body["access_token"]).toBe("string");
      const user = body["user"] as Record<string, unknown>;
      expect(user["id"]).toMatch(/^usr_[0-9a-f-]{36}$/);
      expect(user["email"]).toBe("ada@example.com");
      expect(user["display_name"]).toBe("Ada");
      expect(user["email_verified_at"]).toBeNull();
      expect(refreshCookie(response)).toBeDefined();
    });

    it("returns 409 VF_CONFLICT for a taken email and sets no cookie", async () => {
      const { app } = await start();
      await signUp(app);

      const response = await post(app, "signup", signupBody());

      expect(response.statusCode).toBe(409);
      expect(response.json<{ code: string }>().code).toBe("VF_CONFLICT");
      expect(refreshCookie(response)).toBeUndefined();
    });

    it("cuts a 600-character User-Agent to 500 characters", async () => {
      const { app, db } = await start();

      await post(app, "signup", signupBody(), { ...JSON_HEADERS, "user-agent": "u".repeat(600) });

      const stored = db.refreshTokens();
      expect(stored).toHaveLength(1);
      expect(stored[0]?.userAgent).toHaveLength(500);
    });
  });

  describe("login", () => {
    it("returns the user, the access token and the refresh cookie", async () => {
      const { app } = await start();
      await signUp(app);

      const response = await post(app, "login", { email: "ada@example.com", password: PASSWORD });

      expect(response.statusCode).toBe(200);
      const body = response.json<Record<string, unknown>>();
      expect(body["token_type"]).toBe("Bearer");
      expect(body["expires_in"]).toBe(900);
      expect(typeof body["access_token"]).toBe("string");
      expect((body["user"] as Record<string, unknown>)["email"]).toBe("ada@example.com");
      expect(refreshCookie(response)).toBeDefined();
    });

    it("answers a wrong password and an unknown email identically, with no cookie", async () => {
      const { app } = await start();
      await signUp(app);

      const wrong = await post(app, "login", {
        email: "ada@example.com",
        password: "wrong-password-123",
      });
      const unknown = await post(app, "login", {
        email: "nobody@example.com",
        password: PASSWORD,
      });

      expect(wrong.statusCode).toBe(401);
      expect(unknown.statusCode).toBe(401);
      const wrongBody = wrong.json<Record<string, unknown>>();
      const unknownBody = unknown.json<Record<string, unknown>>();
      expect(wrongBody["code"]).toBe("VF_INVALID_CREDENTIALS");
      expect({ ...wrongBody, request_id: "x" }).toEqual({ ...unknownBody, request_id: "x" });
      expect(setCookies(wrong)).toHaveLength(0);
      expect(setCookies(unknown)).toHaveLength(0);
    });
  });

  describe("refresh", () => {
    it("returns 401 VF_UNAUTHENTICATED without the cookie", async () => {
      const { app } = await start();

      const response = await post(app, "refresh", {});

      expect(response.statusCode).toBe(401);
      expect(response.json<{ code: string }>().code).toBe("VF_UNAUTHENTICATED");
    });

    it("rotates the cookie and returns only the access token fields", async () => {
      const { app } = await start();
      const oldToken = await signUp(app);

      const response = await post(app, "refresh", {}, withCookie(oldToken));

      expect(response.statusCode).toBe(200);
      const body = response.json<Record<string, unknown>>();
      expect(Object.keys(body).sort()).toEqual(["access_token", "expires_in", "token_type"]);
      expect(body["token_type"]).toBe("Bearer");
      expect(body["expires_in"]).toBe(900);
      const newCookie = refreshCookie(response);
      expect(newCookie?.value).toBeTruthy();
      expect(newCookie?.value).not.toBe(oldToken);
    });

    it("answers a replayed rotated token with VF_REFRESH_REUSED and clears the cookie", async () => {
      const { app, db } = await start();
      const oldToken = await signUp(app);
      await post(app, "refresh", {}, withCookie(oldToken));

      const replay = await post(app, "refresh", {}, withCookie(oldToken));

      expect(replay.statusCode).toBe(401);
      expect(replay.json<{ code: string }>().code).toBe("VF_REFRESH_REUSED");
      expect(isCleared(refreshCookie(replay))).toBe(true);
      expect(db.refreshTokens().every((row) => row.revokedAt !== null)).toBe(true);
    });
  });

  describe("logout", () => {
    it("returns 401 VF_UNAUTHENTICATED without the cookie", async () => {
      const { app } = await start();

      const response = await post(app, "logout", {});

      expect(response.statusCode).toBe(401);
      expect(response.json<{ code: string }>().code).toBe("VF_UNAUTHENTICATED");
    });

    it("returns 204, clears the cookie and revokes the session", async () => {
      const { app, db } = await start();
      const token = await signUp(app);

      const response = await post(app, "logout", {}, withCookie(token));

      expect(response.statusCode).toBe(204);
      expect(response.body).toBe("");
      expect(isCleared(refreshCookie(response))).toBe(true);
      expect(db.refreshTokens().every((row) => row.revokedAt !== null)).toBe(true);
    });
  });

  describe("cookies when the database fails", () => {
    const failures: [string, Error, number, string][] = [
      [
        "a dependency failure",
        new DomainError("VF_DEPENDENCY_UNAVAILABLE", "pg pool timeout"),
        503,
        "VF_DEPENDENCY_UNAVAILABLE",
      ],
      ["an unexpected error", new Error("boom"), 500, "VF_INTERNAL_ERROR"],
    ];

    it.each(failures)(
      "refresh sends no Set-Cookie header on %s, so the browser keeps its cookie",
      async (_name, failure, status, code) => {
        const { app } = await start({ db: new FailingDb(failure) });

        const response = await post(app, "refresh", {}, withCookie("some-token"));

        expect(response.statusCode).toBe(status);
        expect(response.json<{ code: string }>().code).toBe(code);
        expect(response.headers["set-cookie"]).toBeUndefined();
      },
    );

    it.each(failures)(
      "logout sends no Set-Cookie header on %s, so the browser can retry",
      async (_name, failure, status, code) => {
        const { app } = await start({ db: new FailingDb(failure) });

        const response = await post(app, "logout", {}, withCookie("some-token"));

        expect(response.statusCode).toBe(status);
        expect(response.json<{ code: string }>().code).toBe(code);
        expect(response.headers["set-cookie"]).toBeUndefined();
      },
    );

    it("logout of an unknown token answers 401 and clears the cookie", async () => {
      const { app } = await start();

      const response = await post(app, "logout", {}, withCookie("unknown-token"));

      expect(response.statusCode).toBe(401);
      expect(isCleared(refreshCookie(response))).toBe(true);
    });

    it("refresh of an unknown token answers 401 and clears the cookie", async () => {
      const { app } = await start();

      const response = await post(app, "refresh", {}, withCookie("unknown-token"));

      expect(response.statusCode).toBe(401);
      expect(isCleared(refreshCookie(response))).toBe(true);
    });
  });

  describe("email verification", () => {
    it("sets email_verified_at for a real token", async () => {
      const { app, db } = await start();
      await signUp(app);

      const response = await post(
        app,
        "email/verify",
        { token: verificationTokenFrom(db) },
        { "content-type": "application/json" },
      );

      expect(response.statusCode).toBe(200);
      const body = response.json<{ email_verified_at: string }>();
      expect(new Date(body.email_verified_at).toISOString()).toBe(body.email_verified_at);
      expect(db.users()[0]?.emailVerifiedAt).not.toBeNull();
    });

    it("returns 400 VF_TOKEN_INVALID for an unknown token", async () => {
      const { app } = await start();

      const response = await post(
        app,
        "email/verify",
        { token: "unknown" },
        { "content-type": "application/json" },
      );

      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe("VF_TOKEN_INVALID");
    });
  });

  describe("resend verification email", () => {
    const BEARER_JSON = (accessToken: string): Record<string, string> => ({
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    });

    /** Signs up the default user and returns the access token from the response body. */
    async function signUpForAccessToken(app: NestFastifyApplication): Promise<string> {
      const response = await post(app, "signup", signupBody());
      expect(response.statusCode).toBe(201);
      return response.json<{ access_token: string }>().access_token;
    }

    it("queues one new verification email for a signed-in user, without an Origin header", async () => {
      const { app, db } = await start();
      const accessToken = await signUpForAccessToken(app);
      expect(db.outbox()).toHaveLength(1);

      const response = await post(app, "email/resend", {}, BEARER_JSON(accessToken));

      expect(response.statusCode).toBe(202);
      expect(response.body).toBe("");
      expect(db.outbox()).toHaveLength(2);
      expect(db.outbox()[1]?.template).toBe("email_verify");
    });

    it("sends no-store on the 202", async () => {
      const { app } = await start();
      const accessToken = await signUpForAccessToken(app);

      const response = await post(app, "email/resend", {}, BEARER_JSON(accessToken));

      expect(response.statusCode).toBe(202);
      expect(response.headers["cache-control"]).toBe("no-store");
    });

    it("refuses a request without Authorization and queues nothing", async () => {
      const { app, db } = await start();
      await signUpForAccessToken(app);

      const response = await post(
        app,
        "email/resend",
        {},
        {
          "content-type": "application/json",
        },
      );

      expect(response.statusCode).toBe(401);
      expect(response.json<{ code: string }>().code).toBe("VF_UNAUTHENTICATED");
      expect(db.outbox()).toHaveLength(1);
    });

    it("refuses a request that has only the refresh cookie", async () => {
      const { app, db } = await start();
      const refreshToken = await signUp(app);

      const response = await post(app, "email/resend", {}, withCookie(refreshToken));

      expect(response.statusCode).toBe(401);
      expect(db.outbox()).toHaveLength(1);
    });

    it("returns 409 VF_ALREADY_VERIFIED for a verified user", async () => {
      const { app, db } = await start();
      const accessToken = await signUpForAccessToken(app);
      const verified = await post(
        app,
        "email/verify",
        { token: verificationTokenFrom(db) },
        { "content-type": "application/json" },
      );
      expect(verified.statusCode).toBe(200);

      const response = await post(app, "email/resend", {}, BEARER_JSON(accessToken));

      expect(response.statusCode).toBe(409);
      expect(response.json<{ code: string }>().code).toBe("VF_ALREADY_VERIFIED");
      expect(db.outbox()).toHaveLength(1);
    });

    it("returns 429 VF_RATE_LIMITED after 3 emails in an hour, sign-up email included", async () => {
      const { app, db } = await start();
      const accessToken = await signUpForAccessToken(app);

      const first = await post(app, "email/resend", {}, BEARER_JSON(accessToken));
      const second = await post(app, "email/resend", {}, BEARER_JSON(accessToken));
      const third = await post(app, "email/resend", {}, BEARER_JSON(accessToken));

      expect([first.statusCode, second.statusCode]).toEqual([202, 202]);
      expect(third.statusCode).toBe(429);
      expect(third.json<{ code: string }>().code).toBe("VF_RATE_LIMITED");
      expect(db.outbox()).toHaveLength(3);
    });

    it("refuses a form content type", async () => {
      const { app, db } = await start();
      const accessToken = await signUpForAccessToken(app);

      const response = await post(app, "email/resend", "a=b", {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/x-www-form-urlencoded",
      });

      expect(response.statusCode).toBe(415);
      expect(db.outbox()).toHaveLength(1);
    });

    it("refuses a body with an extra field", async () => {
      const { app, db } = await start();
      const accessToken = await signUpForAccessToken(app);

      const response = await post(
        app,
        "email/resend",
        { email: "x@example.com" },
        BEARER_JSON(accessToken),
      );

      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe("VF_VALIDATION_FAILED");
      expect(db.outbox()).toHaveLength(1);
    });
  });

  describe("refresh cookie and token secrecy", () => {
    it("sets HttpOnly, Secure, SameSite=Strict, Path=/api/v1/auth and no Domain", async () => {
      const { app } = await start();

      const cookie = refreshCookie(await post(app, "signup", signupBody()));

      expect(cookie).toBeDefined();
      expect(cookie?.attributes.has("httponly")).toBe(true);
      expect(cookie?.attributes.has("secure")).toBe(true);
      expect(cookie?.attributes.get("samesite")?.toLowerCase()).toBe("strict");
      expect(cookie?.attributes.get("path")).toBe("/api/v1/auth");
      expect(cookie?.attributes.has("domain")).toBe(false);
    });

    it("gives the cookie a lifetime above 0 and at most 14 days", async () => {
      const { app } = await start();

      const cookie = refreshCookie(await post(app, "signup", signupBody()));

      const maxAge = Number(cookie?.attributes.get("max-age"));
      expect(maxAge).toBeGreaterThan(0);
      expect(maxAge).toBeLessThanOrEqual(1209600);
    });

    it("never puts the refresh token in a response body", async () => {
      const { app } = await start();
      const signup = await post(app, "signup", signupBody());
      const signupToken = refreshCookie(signup)?.value ?? "";
      const login = await post(app, "login", { email: "ada@example.com", password: PASSWORD });
      const loginToken = refreshCookie(login)?.value ?? "";
      const refresh = await post(app, "refresh", {}, withCookie(signupToken));
      const refreshToken = refreshCookie(refresh)?.value ?? "";

      expect(signupToken).not.toBe("");
      expect(loginToken).not.toBe("");
      expect(refreshToken).not.toBe("");
      expect(signup.body).not.toContain(signupToken);
      expect(login.body).not.toContain(loginToken);
      expect(refresh.body).not.toContain(refreshToken);
    });

    it("never puts the access token in a Set-Cookie header", async () => {
      const { app } = await start();

      const response = await post(app, "signup", signupBody());

      const accessToken = response.json<{ access_token: string }>().access_token;
      expect(accessToken).toBeTruthy();
      expect(String(response.headers["set-cookie"])).not.toContain(accessToken);
    });
  });
});
