import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { S4_REDACT_PATHS } from "./redact-paths.ts";

type LogLine = Record<string, unknown>;

const F17_KEYS = [
  "access_token",
  "refresh_token",
  "id_token",
  "code",
  "code_verifier",
  "password_hash",
] as const;

function logOnce(payload: object): LogLine {
  const lines: LogLine[] = [];
  const logger = createLogger({
    service: "control-plane",
    level: "trace",
    extraRedactPaths: S4_REDACT_PATHS,
    destination: {
      write(line: string): void {
        lines.push(JSON.parse(line) as LogLine);
      },
    },
  });
  logger.info(payload);
  const line = lines[0];
  if (line === undefined) {
    throw new Error("no log line was written");
  }
  return line;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

describe("S4_REDACT_PATHS", () => {
  it("S4 redact paths cover the F17 keys at top level and one level down", () => {
    const values = Object.fromEntries(F17_KEYS.map((key) => [key, `secret-${key}`]));

    const line = logOnce({ ...values, body: { ...values } });

    const body = asRecord(line["body"]);
    for (const key of F17_KEYS) {
      expect(line[key]).toBe("[redacted]");
      expect(body[key]).toBe("[redacted]");
    }
  });

  it("redacts the camelCase names the API uses for the same values", () => {
    const keys = ["accessToken", "refreshToken", "idToken", "codeVerifier", "passwordHash"];
    const values = Object.fromEntries(keys.map((key) => [key, `secret-${key}`]));

    const line = logOnce({ ...values, data: { ...values } });

    const data = asRecord(line["data"]);
    for (const key of keys) {
      expect(line[key]).toBe("[redacted]");
      expect(data[key]).toBe("[redacted]");
    }
  });

  it("redacts credential and username at top level and one level down", () => {
    const line = logOnce({
      credential: "c-secret",
      username: "u-secret",
      body: { credential: "c-secret", username: "u-secret" },
    });

    const body = asRecord(line["body"]);
    expect(line["credential"]).toBe("[redacted]");
    expect(line["username"]).toBe("[redacted]");
    expect(body["credential"]).toBe("[redacted]");
    expect(body["username"]).toBe("[redacted]");
  });

  it("redacts upstream credential fields two levels down, as in a logged request body", () => {
    const line = logOnce({
      req: { body: { credential: { secret: "s-value" }, password: "p-value" } },
      res: { data: { secret: "k-value" } },
    });

    const body = asRecord(asRecord(line["req"])["body"]);
    const data = asRecord(asRecord(line["res"])["data"]);
    expect(body["credential"]).toBe("[redacted]");
    expect(body["password"]).toBe("[redacted]");
    expect(data["secret"]).toBe("[redacted]");
  });

  it("Set-Cookie headers are redacted on req and res", () => {
    const line = logOnce({
      req: { headers: { "set-cookie": "sid=abc" } },
      res: { headers: { "set-cookie": "sid=def" } },
    });

    const reqHeaders = asRecord(asRecord(line["req"])["headers"]);
    const resHeaders = asRecord(asRecord(line["res"])["headers"]);
    expect(reqHeaders["set-cookie"]).toBe("[redacted]");
    expect(resHeaders["set-cookie"]).toBe("[redacted]");
  });

  it("the S4 list is frozen", () => {
    expect(Object.isFrozen(S4_REDACT_PATHS)).toBe(true);
  });
});
