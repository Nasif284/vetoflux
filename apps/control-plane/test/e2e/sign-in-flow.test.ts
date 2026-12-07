// End-to-end test for spec s4-sign-in step 25 (§11 "End-to-end"): the real app from `createApp`
// (real use cases, real Prisma adapters, real crypto) on a real migrated Postgres, as the s4_app
// login. Requests go through `app.inject`, so no port is opened.
import { randomBytes } from "node:crypto";
import { openWithAad } from "@vetoflux/crypto";
import { createLogger } from "@vetoflux/logger";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadS4Config, S4_REDACT_PATHS } from "../../src/config.ts";
import { createApp } from "../../src/create-app.ts";
import { outboxAssociatedData } from "../../src/modules/identity/infrastructure/prisma/prisma-email-outbox.ts";
import { startMigratedPostgres, type MigratedPostgres } from "../support/migrated-postgres.ts";

const DASHBOARD = "http://localhost:5173";
const JSON_HEADERS = { origin: DASHBOARD, "content-type": "application/json" };
const EMAIL = `ada-${randomBytes(6).toString("hex")}@example.com`;
const PASSWORD = "Correct-Horse-Battery-9!";
const API = "/api/v1/auth";

const jwtKey = randomBytes(32);
const emailKey = randomBytes(32);

let db: MigratedPostgres | undefined;
let app: NestFastifyApplication | undefined;
const logLines: string[] = [];

beforeAll(async () => {
  db = await startMigratedPostgres();
  const config = loadS4Config({
    S4_DATABASE_URL: db.appDatabaseUrl,
    JWT_SIGNING_KEY: jwtKey.toString("base64"),
    EMAIL_PAYLOAD_KEY: emailKey.toString("base64"),
    DASHBOARD_ORIGIN: DASHBOARD,
    API_PUBLIC_URL: "http://localhost:3000",
  });
  const logger = createLogger({
    service: "control-plane-e2e",
    level: "info",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: { write: (line: string) => void logLines.push(line) },
  });
  app = await createApp({ config, logger });
});

afterAll(async () => {
  await app?.close();
  await db?.stop();
});

// ---------- helpers ----------

function theApp(): NestFastifyApplication {
  if (app === undefined) {
    throw new Error("the app was not built");
  }
  return app;
}

function post(
  path: string,
  payload: Record<string, unknown>,
  headers: Record<string, string> = JSON_HEADERS,
): Promise<LightMyRequestResponse> {
  return theApp().inject({ method: "POST", url: `${API}/${path}`, headers, payload });
}

/** The "name=value" part of the vf_refresh Set-Cookie header, ready for a Cookie header. */
function refreshCookiePair(response: LightMyRequestResponse): string {
  const header = response.headers["set-cookie"];
  const all = typeof header === "string" ? [header] : (header ?? []);
  const found = all.find((cookie) => cookie.startsWith("vf_refresh="));
  if (found === undefined) {
    throw new Error("no vf_refresh cookie in the response");
  }
  return found.split(";")[0] ?? "";
}

const cookieValue = (pair: string): string => pair.slice("vf_refresh=".length);

/** Reads the newest queued email, as the Day 3 worker would, and returns the link. */
async function newestVerificationLink(): Promise<URL> {
  if (db === undefined) {
    throw new Error("the database was not started");
  }
  const row = await db.pg.query(
    // No WHERE on the address: the helper takes no parameters, and SQL is never built by
    // splicing values in (CLAUDE.md). This flow creates one account, so the newest row is its.
    "SELECT id || ':' || template || ':' || to_email || ':' || encode(payload_enc, 'hex') " +
      "FROM email_outbox " +
      "ORDER BY created_at DESC, id DESC LIMIT 1",
  );
  // id, template and address never contain ":", so the first three colons split the row.
  const [rowId = "", template = "", toEmail = "", payloadHex = ""] = row.split(":");
  const sealed = new Uint8Array(Buffer.from(payloadHex, "hex"));
  const opened = openWithAad(
    new Uint8Array(emailKey),
    sealed,
    outboxAssociatedData({ id: rowId, template, toEmail }),
  );
  const payload = JSON.parse(new TextDecoder().decode(opened)) as { verificationUrl: string };
  return new URL(payload.verificationUrl);
}

// One ordered story: each step needs the one before it, so these are steps of a single flow.
describe("sign up, verify, sign in, refresh, replay (real Postgres)", () => {
  let verifyToken = "";
  let loginCookie = "";
  let loginAccessToken = "";
  let rotatedCookie = "";
  let rotatedAccessToken = "";

  it("signs up a new account", async () => {
    const response = await post("signup", {
      email: EMAIL,
      password: PASSWORD,
      display_name: "Ada",
    });
    expect(response.statusCode).toBe(201);
  });

  it("queues a verification link on the dashboard origin, readable only with the payload key", async () => {
    const link = await newestVerificationLink();
    expect(link.origin).toBe(DASHBOARD);
    expect(link.pathname).toBe("/verify-email");
    verifyToken = link.searchParams.get("token") ?? "";
    expect(verifyToken.length).toBeGreaterThan(20);
  });

  it("verifies the email with the token from the link", async () => {
    const response = await post(
      "email/verify",
      { token: verifyToken },
      { "content-type": "application/json" },
    );
    expect(response.statusCode).toBe(200);
    expect(typeof response.json<{ email_verified_at: string }>().email_verified_at).toBe("string");
  });

  it("signs in and sets the refresh cookie", async () => {
    const response = await post("login", { email: EMAIL, password: PASSWORD });
    expect(response.statusCode).toBe(200);
    loginAccessToken = response.json<{ access_token: string }>().access_token;
    expect(loginAccessToken.length).toBeGreaterThan(20);
    loginCookie = refreshCookiePair(response);
    expect(cookieValue(loginCookie).length).toBeGreaterThan(20);
  });

  it("refreshes with the login cookie and gets a new cookie", async () => {
    const response = await post("refresh", {}, { ...JSON_HEADERS, cookie: loginCookie });
    expect(response.statusCode).toBe(200);
    rotatedAccessToken = response.json<{ access_token: string }>().access_token;
    rotatedCookie = refreshCookiePair(response);
    expect(rotatedCookie).not.toBe(loginCookie);
  });

  it("refuses the replayed login cookie with VF_REFRESH_REUSED", async () => {
    const response = await post("refresh", {}, { ...JSON_HEADERS, cookie: loginCookie });
    expect(response.statusCode).toBe(401);
    expect(response.json<{ code: string }>().code).toBe("VF_REFRESH_REUSED");
  });

  it("refuses the newest cookie too, because the whole family was revoked", async () => {
    const response = await post("refresh", {}, { ...JSON_HEADERS, cookie: rotatedCookie });
    expect(response.statusCode).toBe(401);
  });

  it("answers 409 VF_ALREADY_VERIFIED when a verified user asks for another email", async () => {
    const response = await post(
      "email/resend",
      {},
      { authorization: `Bearer ${loginAccessToken}`, "content-type": "application/json" },
    );
    expect(response.statusCode).toBe(409);
    expect(response.json<{ code: string }>().code).toBe("VF_ALREADY_VERIFIED");
  });

  it("wrote no secret and no personal data to the logs", () => {
    const text = logLines.join("\n");
    const forbidden: Record<string, string> = {
      email: EMAIL,
      password: PASSWORD,
      "login refresh cookie": cookieValue(loginCookie),
      "login refresh cookie (decoded)": decodeURIComponent(cookieValue(loginCookie)),
      "rotated refresh cookie": cookieValue(rotatedCookie),
      "login access token": loginAccessToken,
      "rotated access token": rotatedAccessToken,
      "verify token": verifyToken,
      "query marker": "?token=",
    };
    for (const [label, value] of Object.entries(forbidden)) {
      expect(value.length, `${label} was captured`).toBeGreaterThan(0);
      expect(text, `${label} found in logs`).not.toContain(value);
    }
  });

  it("logs each request with a request_id and the route pattern", () => {
    const parsed = logLines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const completed = parsed.filter((line) => line["msg"] === "request completed");
    // signup, verify, login, refresh three times, resend (developer's fix, 4 Dec 2026).
    expect(completed).toHaveLength(7);
    for (const line of completed) {
      expect(typeof line["request_id"]).toBe("string");
    }
    // Fastify writes `req` on "incoming request" only; the two lines share the request_id.
    const verifyLine = parsed.find(
      (line) =>
        line["msg"] === "incoming request" &&
        JSON.stringify(line["req"]).includes("/api/v1/auth/email/verify"),
    );
    expect(verifyLine).toBeDefined();
    expect(completed.map((line) => line["request_id"])).toContain(verifyLine?.["request_id"]);
  });
});
