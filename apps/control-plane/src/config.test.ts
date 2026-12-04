// Unit tests for spec s4-sign-in step 25: S4 configuration (§4.9, §10 "bad config: S4 exits
// before listening"). Pure: no files, no network.
import { ConfigError, Secret, type Env } from "@vetoflux/config";
import { describe, expect, it } from "vitest";
import { loadS4Config, S4_REDACT_PATHS } from "./config.ts";

const b64 = (bytes: number, fill = 7): string => Buffer.alloc(bytes, fill).toString("base64");

// Values chosen so each one is easy to search for in an error message.
const DB_PASSWORD = "hunter2-db-password";
const DATABASE_URL = `postgresql://s4_app:${DB_PASSWORD}@db.internal:5432/vetoflux`;
const JWT_KEY = b64(32, 11);
const EMAIL_KEY = b64(32, 13);

function validEnv(overrides: Record<string, string | undefined> = {}): Env {
  const env: Record<string, string | undefined> = {
    S4_DATABASE_URL: DATABASE_URL,
    JWT_SIGNING_KEY: JWT_KEY,
    EMAIL_PAYLOAD_KEY: EMAIL_KEY,
    DASHBOARD_ORIGIN: "http://localhost:5173",
    API_PUBLIC_URL: "http://localhost:3000",
    ...overrides,
  };
  return env;
}

/** Runs loadS4Config and returns the ConfigError it must throw. */
function failureOf(overrides: Record<string, string | undefined>): ConfigError {
  try {
    loadS4Config(validEnv(overrides));
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error("loadS4Config did not throw");
}

const namedVariables = (error: ConfigError): string[] =>
  error.problems.map((problem) => problem.variable);

describe("loadS4Config: rejects bad config (fail closed)", () => {
  it("rejects a missing S4_DATABASE_URL and names it", () => {
    const error = failureOf({ S4_DATABASE_URL: undefined });
    expect(namedVariables(error)).toContain("S4_DATABASE_URL");
  });

  it("rejects a JWT_SIGNING_KEY of 31 bytes", () => {
    const error = failureOf({ JWT_SIGNING_KEY: b64(31) });
    expect(namedVariables(error)).toContain("JWT_SIGNING_KEY");
  });

  it("rejects an EMAIL_PAYLOAD_KEY of 16 bytes", () => {
    const error = failureOf({ EMAIL_PAYLOAD_KEY: b64(16) });
    expect(namedVariables(error)).toContain("EMAIL_PAYLOAD_KEY");
  });

  it("rejects an EMAIL_PAYLOAD_KEY of 33 bytes (AES-256 needs exactly 32)", () => {
    const error = failureOf({ EMAIL_PAYLOAD_KEY: b64(33) });
    expect(namedVariables(error)).toContain("EMAIL_PAYLOAD_KEY");
  });

  it("rejects a key that is not valid base64", () => {
    const jwt = failureOf({ JWT_SIGNING_KEY: "!".repeat(44) });
    expect(namedVariables(jwt)).toContain("JWT_SIGNING_KEY");
    const email = failureOf({ EMAIL_PAYLOAD_KEY: `${b64(32).slice(0, 20)}!${b64(32).slice(21)}` });
    expect(namedVariables(email)).toContain("EMAIL_PAYLOAD_KEY");
  });

  it("rejects a DASHBOARD_ORIGIN that has a path", () => {
    const error = failureOf({ DASHBOARD_ORIGIN: "http://localhost:5173/app" });
    expect(namedVariables(error)).toContain("DASHBOARD_ORIGIN");
  });

  it("rejects a DASHBOARD_ORIGIN that has a query", () => {
    const error = failureOf({ DASHBOARD_ORIGIN: "http://localhost:5173/?x=1" });
    expect(namedVariables(error)).toContain("DASHBOARD_ORIGIN");
  });

  it("rejects a DASHBOARD_ORIGIN that is not http or https", () => {
    const error = failureOf({ DASHBOARD_ORIGIN: "ftp://localhost:5173" });
    expect(namedVariables(error)).toContain("DASHBOARD_ORIGIN");
  });

  it("rejects an API_PUBLIC_URL that is not http or https", () => {
    const error = failureOf({ API_PUBLIC_URL: "ftp://api.example.com" });
    expect(namedVariables(error)).toContain("API_PUBLIC_URL");
  });

  it.each(["abc", "10.0.0.0/33", "300.1.1.1", "*", "loopback", "10.0.0.1,", "10.0.0.1/8/8"])(
    "rejects TRUST_PROXY = %s (only IP addresses and CIDR ranges)",
    (value) => {
      const error = failureOf({ TRUST_PROXY: value });
      expect(namedVariables(error)).toContain("TRUST_PROXY");
    },
  );

  it("does not accept the old TRUST_PROXY_HOPS as a way to trust proxies", () => {
    expect(loadS4Config(validEnv({ TRUST_PROXY_HOPS: "2" })).trustedProxies).toEqual([]);
  });

  it("rejects a LOG_LEVEL that is not one of the known levels", () => {
    const error = failureOf({ LOG_LEVEL: "verbose" });
    expect(namedVariables(error)).toContain("LOG_LEVEL");
  });

  it("reports several problems together", () => {
    const names = ["S4_DATABASE_URL", "JWT_SIGNING_KEY", "DASHBOARD_ORIGIN", "LOG_LEVEL"];
    const error = failureOf({
      S4_DATABASE_URL: undefined,
      JWT_SIGNING_KEY: b64(8),
      DASHBOARD_ORIGIN: "http://localhost:5173/app",
      LOG_LEVEL: "verbose",
    });
    expect(namedVariables(error)).toEqual(expect.arrayContaining(names));
    for (const name of names) {
      expect(error.message).toContain(name);
    }
  });

  it("never puts a secret value in the error message, the problems or the JSON", () => {
    const badJwt = b64(31, 99);
    const badEmail = b64(16, 98);
    const error = failureOf({
      JWT_SIGNING_KEY: badJwt,
      EMAIL_PAYLOAD_KEY: badEmail,
      LOG_LEVEL: "verbose",
    });
    const everything = [
      error.message,
      error.stack ?? "",
      JSON.stringify(error),
      JSON.stringify(error.problems),
    ].join("\n");

    for (const value of [badJwt, badEmail, JWT_KEY, EMAIL_KEY, DATABASE_URL, DB_PASSWORD]) {
      expect(everything).not.toContain(value);
    }
  });

  it("does not echo the database password when only the database URL is wrong", () => {
    const error = failureOf({ S4_DATABASE_URL: `not a url with ${DB_PASSWORD}` });
    expect(namedVariables(error)).toContain("S4_DATABASE_URL");
    expect(error.message).not.toContain(DB_PASSWORD);
  });
});

describe("loadS4Config: valid config", () => {
  it("loads a full valid env with the right types and the defaults", () => {
    const config = loadS4Config(validEnv());

    expect(config.port).toBe(3000);
    expect(config.host).toBe("127.0.0.1");
    expect(config.logLevel).toBe("info");
    expect(config.trustedProxies).toEqual([]);
    expect(config.dashboardOrigin).toBe("http://localhost:5173");
    expect(config.apiPublicUrl.replace(/\/$/, "")).toBe("http://localhost:3000");

    expect(config.databaseUrl).toBeInstanceOf(Secret);
    expect(config.databaseUrl.reveal()).toBe(DATABASE_URL);

    expect(config.jwtSigningKey).toBeInstanceOf(Uint8Array);
    expect(config.jwtSigningKey).toHaveLength(32);
    expect(Buffer.from(config.jwtSigningKey).equals(Buffer.alloc(32, 11))).toBe(true);
    expect(config.emailPayloadKey).toBeInstanceOf(Uint8Array);
    expect(config.emailPayloadKey).toHaveLength(32);
    expect(Buffer.from(config.emailPayloadKey).equals(Buffer.alloc(32, 13))).toBe(true);
  });

  it("takes explicit values over the defaults", () => {
    const config = loadS4Config(
      validEnv({
        PORT: "8080",
        HOST: "0.0.0.0",
        LOG_LEVEL: "debug",
        TRUST_PROXY: "10.0.0.0/8, 192.168.1.10",
        JWT_SIGNING_KEY: b64(64),
      }),
    );
    expect(config.port).toBe(8080);
    expect(config.host).toBe("0.0.0.0");
    expect(config.logLevel).toBe("debug");
    expect(config.trustedProxies).toEqual(["10.0.0.0/8", "192.168.1.10"]);
    expect(config.jwtSigningKey).toHaveLength(64);
  });

  it("accepts a DASHBOARD_ORIGIN with only a trailing slash", () => {
    const config = loadS4Config(validEnv({ DASHBOARD_ORIGIN: "https://app.example.com/" }));
    expect(new URL(config.dashboardOrigin).origin).toBe("https://app.example.com");
  });

  it("accepts IPv4 and IPv6 addresses and ranges in TRUST_PROXY", () => {
    expect(
      loadS4Config(validEnv({ TRUST_PROXY: "127.0.0.1,::1,10.0.0.0/8,fd00::/8" })).trustedProxies,
    ).toEqual(["127.0.0.1", "::1", "10.0.0.0/8", "fd00::/8"]);
  });

  it("prints the database URL as [redacted]", () => {
    const config = loadS4Config(validEnv());
    expect(String(config.databaseUrl)).toBe("[redacted]");
    expect(JSON.stringify(config)).not.toContain(DB_PASSWORD);
    expect(JSON.stringify(config.databaseUrl)).toBe('"[redacted]"');
  });

  it("exports the extra redact paths from spec section 4.9", () => {
    expect(S4_REDACT_PATHS).toEqual(
      expect.arrayContaining([
        'res.headers["set-cookie"]',
        "access_token",
        "refresh_token",
        "id_token",
        "code",
        "code_verifier",
        "state",
        "nonce",
        "email",
        "*.email",
        "display_name",
      ]),
    );
  });
});
