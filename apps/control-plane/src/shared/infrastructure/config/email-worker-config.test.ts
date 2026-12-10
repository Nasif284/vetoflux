import { ConfigError, Secret, type Env } from "@vetoflux/config";
import { describe, expect, it } from "vitest";
import { anEmailWorkerConfig } from "../../../../test/builders/email-worker-config.builder.ts";
import { emailPayloadKeyBytes, loadEmailWorkerConfig } from "./email-worker-config.ts";

const DATABASE_URL = "postgres://s4_system:pw-not-real@db.internal:5432/vf_control";
const PAYLOAD_KEY = "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM=";
const BASE_ENV: Record<string, string> = {
  EMAIL_WORKER_DATABASE_URL: DATABASE_URL,
  EMAIL_PAYLOAD_KEY: PAYLOAD_KEY,
  DASHBOARD_ORIGIN: "https://app.example.com",
  EMAIL_FROM: "no-reply@vetoflux.example",
  SMTP_HOST: "smtp.example.com",
};

function envWith(overrides: Record<string, string | undefined> = {}): Env {
  const env: Record<string, string | undefined> = { ...BASE_ENV, ...overrides };
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
}

function loadError(env: Env): ConfigError {
  try {
    loadEmailWorkerConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected loadEmailWorkerConfig to throw a ConfigError");
}

function problemVariables(error: ConfigError): string[] {
  return error.problems.map((problem) => problem.variable);
}

describe("loadEmailWorkerConfig", () => {
  it("loads from an env that holds only the worker's variables", () => {
    const config = loadEmailWorkerConfig(envWith());

    expect(config.EMAIL_WORKER_DATABASE_URL).toBeInstanceOf(Secret);
    expect(config.EMAIL_WORKER_DATABASE_URL.reveal()).toBe(DATABASE_URL);
    expect(config.DASHBOARD_ORIGIN).toBe("https://app.example.com");
    expect(config.EMAIL_FROM).toBe("no-reply@vetoflux.example");
    expect(config.SMTP_HOST).toBe("smtp.example.com");
  });

  it("applies the documented defaults", () => {
    const config = loadEmailWorkerConfig(envWith());

    expect(config).toMatchObject({
      EMAIL_FROM_NAME: "Vetoflux",
      SMTP_PORT: 587,
      SMTP_REQUIRE_TLS: true,
      SMTP_USER: null,
      SMTP_PASSWORD: null,
      EMAIL_POLL_INTERVAL_MS: 2_000,
      EMAIL_BATCH_SIZE: 10,
      LOG_LEVEL: "info",
      SHUTDOWN_GRACE_MS: 25_000,
    });
  });

  it("holds none of the API's variables, even when they are in the environment", () => {
    const config = loadEmailWorkerConfig(
      envWith({
        DATABASE_URL: "postgres://s4_app:api-pw@localhost/vf_control",
        ACCESS_TOKEN_SIGNING_KEY: "ERERERERERERERERERERERERERERERERERERERERERE=",
        OAUTH_STATE_KEY: "IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiI=",
        GOOGLE_CLIENT_ID: "google-client-id-not-real",
        GOOGLE_CLIENT_SECRET: "google-secret-not-real",
        GOOGLE_REDIRECT_URI: "http://localhost:3000/api/v1/auth/google/callback",
        TRUSTED_PROXY_CIDRS: "none",
      }),
    );

    for (const name of [
      "DATABASE_URL",
      "ACCESS_TOKEN_SIGNING_KEY",
      "OAUTH_STATE_KEY",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "GOOGLE_REDIRECT_URI",
      "TRUSTED_PROXY_CIDRS",
    ]) {
      expect(Object.keys(config)).not.toContain(name);
    }
  });

  it("the config object never prints a secret", () => {
    const config = loadEmailWorkerConfig(
      envWith({ SMTP_USER: "mailer", SMTP_PASSWORD: "smtp-pw-not-real" }),
    );

    const printed = JSON.stringify(config);

    expect(printed).not.toContain("pw-not-real");
    expect(printed).not.toContain(PAYLOAD_KEY);
  });

  describe("EMAIL_WORKER_DATABASE_URL", () => {
    it("is required, and the error names the variable but no value", () => {
      const error = loadError(
        envWith({ EMAIL_WORKER_DATABASE_URL: undefined, EXTRA: "leaky-123" }),
      );

      expect(problemVariables(error)).toContain("EMAIL_WORKER_DATABASE_URL");
      expect(error.message).not.toContain("leaky-123");
      expect(error.message).not.toContain("pw-not-real");
    });
  });

  describe("EMAIL_PAYLOAD_KEY", () => {
    it("is required", () => {
      expect(problemVariables(loadError(envWith({ EMAIL_PAYLOAD_KEY: undefined })))).toContain(
        "EMAIL_PAYLOAD_KEY",
      );
    });

    it.each([
      ["too short", "MzMzMzMzMzM="],
      ["base64url instead of standard base64", "-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_8="],
      ["with a character outside the alphabet", "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMz!="],
      ["without the padding", "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM"],
      ["33 bytes", "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMz"],
    ])("refuses a key that is %s, without printing it", (_label, value) => {
      const error = loadError(envWith({ EMAIL_PAYLOAD_KEY: value }));

      expect(problemVariables(error)).toContain("EMAIL_PAYLOAD_KEY");
      expect(error.message).not.toContain(value);
    });

    it("emailPayloadKeyBytes returns the 32 decoded bytes", () => {
      const bytes = emailPayloadKeyBytes(loadEmailWorkerConfig(envWith()));

      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(bytes).toHaveLength(32);
      expect([...bytes].every((byte) => byte === 0x33)).toBe(true);
    });
  });

  describe("DASHBOARD_ORIGIN", () => {
    it("is required", () => {
      expect(problemVariables(loadError(envWith({ DASHBOARD_ORIGIN: undefined })))).toContain(
        "DASHBOARD_ORIGIN",
      );
    });

    it("with http: is refused unless the host is localhost", () => {
      const error = loadError(envWith({ DASHBOARD_ORIGIN: "http://app.example.com" }));

      expect(problemVariables(error)).toContain("DASHBOARD_ORIGIN");
      expect(error.message).not.toContain("app.example.com");
      expect(
        loadEmailWorkerConfig(envWith({ DASHBOARD_ORIGIN: "http://localhost:5173" })),
      ).toMatchObject({ DASHBOARD_ORIGIN: "http://localhost:5173" });
    });

    it("with http: is refused for a host that only starts with localhost", () => {
      const error = loadError(envWith({ DASHBOARD_ORIGIN: "http://localhost.evil.example" }));

      expect(problemVariables(error)).toContain("DASHBOARD_ORIGIN");
      expect(error.message).not.toContain("evil.example");
    });

    it.each([
      "https://leak-origin.example/",
      "https://leak-origin.example/app",
      "https://leak-origin.example?x=1",
    ])("with a path, query or trailing slash is refused: %s", (origin) => {
      const error = loadError(envWith({ DASHBOARD_ORIGIN: origin }));

      expect(problemVariables(error)).toContain("DASHBOARD_ORIGIN");
      expect(error.message).not.toContain("leak-origin.example");
    });
  });

  describe("EMAIL_FROM", () => {
    it("is required", () => {
      expect(problemVariables(loadError(envWith({ EMAIL_FROM: undefined })))).toContain(
        "EMAIL_FROM",
      );
    });

    it.each([
      ["no @", "no-at-sign.leak-from.example"],
      ["two @", "a@b@leak-from.example"],
      ["an empty local part", "@leak-from.example"],
      ["an empty domain", "sender-leak-from@"],
      ["a space", "send er@leak-from.example"],
      ["a line feed", "sender@leak-from.example\nBcc: x@y.example"],
      ["a carriage return", "sender@leak-from.example\rBcc: x@y.example"],
      ["a tab", "sender@leak-from.example\t"],
    ])("refuses an address with %s, without printing it", (_label, value) => {
      const error = loadError(envWith({ EMAIL_FROM: value }));

      expect(problemVariables(error)).toContain("EMAIL_FROM");
      expect(error.message).not.toContain("leak-from");
    });

    it("accepts a plain address", () => {
      expect(loadEmailWorkerConfig(envWith({ EMAIL_FROM: "a@b.example" }))).toMatchObject({
        EMAIL_FROM: "a@b.example",
      });
    });
  });

  describe("EMAIL_FROM_NAME", () => {
    it("is read when set", () => {
      expect(loadEmailWorkerConfig(envWith({ EMAIL_FROM_NAME: "Acme Alerts" }))).toMatchObject({
        EMAIL_FROM_NAME: "Acme Alerts",
      });
    });

    it.each(["Name\r\nBcc: leak-name@example.com", "Name\nleak-name", "Name\rleak-name"])(
      "refuses a CR or LF, without printing the value: %j",
      (value) => {
        const error = loadError(envWith({ EMAIL_FROM_NAME: value }));

        expect(problemVariables(error)).toContain("EMAIL_FROM_NAME");
        expect(error.message).not.toContain("leak-name");
      },
    );
  });

  describe("SMTP_HOST and SMTP_PORT", () => {
    it("SMTP_HOST is required", () => {
      expect(problemVariables(loadError(envWith({ SMTP_HOST: undefined })))).toContain("SMTP_HOST");
    });

    it.each(["0", "65536", "-1", "25x", "1.5"])("SMTP_PORT refuses %j", (value) => {
      const error = loadError(envWith({ SMTP_PORT: value }));

      expect(problemVariables(error)).toContain("SMTP_PORT");
    });

    it.each([
      ["1", 1],
      ["65535", 65_535],
    ])("SMTP_PORT accepts %s", (value, expected) => {
      expect(loadEmailWorkerConfig(envWith({ SMTP_PORT: value })).SMTP_PORT).toBe(expected);
    });
  });

  describe("SMTP_REQUIRE_TLS", () => {
    it("false is refused for a remote host", () => {
      const error = loadError(
        envWith({ SMTP_REQUIRE_TLS: "false", SMTP_HOST: "smtp.leak-host.example" }),
      );

      expect(problemVariables(error)).toContain("SMTP_REQUIRE_TLS");
      expect(error.message).not.toContain("leak-host.example");
    });

    it.each(["localhost", "127.0.0.1", "::1"])("false is allowed for %s", (host) => {
      const config = loadEmailWorkerConfig(envWith({ SMTP_REQUIRE_TLS: "false", SMTP_HOST: host }));

      expect(config.SMTP_REQUIRE_TLS).toBe(false);
    });

    it("false is refused for a host that only starts with localhost", () => {
      const error = loadError(
        envWith({ SMTP_REQUIRE_TLS: "false", SMTP_HOST: "localhost.evil.example" }),
      );

      expect(problemVariables(error)).toContain("SMTP_REQUIRE_TLS");
    });

    it("refuses a value that is not exactly true or false", () => {
      expect(problemVariables(loadError(envWith({ SMTP_REQUIRE_TLS: "no" })))).toContain(
        "SMTP_REQUIRE_TLS",
      );
    });
  });

  describe("SMTP_USER and SMTP_PASSWORD", () => {
    it("no user means no authentication and no password needed", () => {
      const config = loadEmailWorkerConfig(envWith({ SMTP_USER: undefined }));

      expect(config.SMTP_USER).toBeNull();
      expect(config.SMTP_PASSWORD).toBeNull();
    });

    it("a password without a user is ignored", () => {
      const config = loadEmailWorkerConfig(envWith({ SMTP_PASSWORD: "smtp-pw-not-real" }));

      expect(config.SMTP_PASSWORD).toBeNull();
    });

    it("a user needs a password", () => {
      const error = loadError(envWith({ SMTP_USER: "mailer" }));

      expect(problemVariables(error)).toContain("SMTP_PASSWORD");
      expect(error.message).not.toContain("mailer");
    });

    it("a user with a password gives two Secrets", () => {
      const config = loadEmailWorkerConfig(
        envWith({ SMTP_USER: "mailer", SMTP_PASSWORD: "smtp-pw-not-real" }),
      );

      expect(config.SMTP_USER).toBeInstanceOf(Secret);
      expect(config.SMTP_USER?.reveal()).toBe("mailer");
      expect(config.SMTP_PASSWORD).toBeInstanceOf(Secret);
      expect(config.SMTP_PASSWORD?.reveal()).toBe("smtp-pw-not-real");
    });

    // Security: for some providers the SMTP user name is an access key id or the API token
    // itself, and the worker logs its whole config at startup (review, 10 Dec 2026).
    it("the user is redacted when the config is logged", () => {
      const config = loadEmailWorkerConfig(
        envWith({ SMTP_USER: "AKIA-user-not-real", SMTP_PASSWORD: "smtp-pw-not-real" }),
      );

      expect(JSON.stringify(config)).not.toContain("AKIA-user-not-real");
    });
  });

  describe.each([
    ["EMAIL_POLL_INTERVAL_MS", 100, 60_000],
    ["EMAIL_BATCH_SIZE", 1, 100],
    ["SHUTDOWN_GRACE_MS", 1_000, 120_000],
  ])("%s", (variable, min, max) => {
    it("accepts its minimum and maximum", () => {
      const low = loadEmailWorkerConfig(envWith({ [variable]: String(min) }));
      const high = loadEmailWorkerConfig(envWith({ [variable]: String(max) }));

      expect(low).toMatchObject({ [variable]: min });
      expect(high).toMatchObject({ [variable]: max });
    });

    it.each([
      ["below the minimum", String(min - 1)],
      ["above the maximum", String(max + 1)],
      ["not a whole number", "12abc"],
    ])("refuses a value %s", (_label, value) => {
      const error = loadError(envWith({ [variable]: value }));

      expect(problemVariables(error)).toContain(variable);
    });
  });

  describe("LOG_LEVEL", () => {
    it("is read when set and refuses an unknown level", () => {
      expect(loadEmailWorkerConfig(envWith({ LOG_LEVEL: "debug" })).LOG_LEVEL).toBe("debug");
      expect(problemVariables(loadError(envWith({ LOG_LEVEL: "loud" })))).toContain("LOG_LEVEL");
    });
  });

  it("reports every problem in one ConfigError", () => {
    const error = loadError(envWith({ SMTP_HOST: undefined, EMAIL_FROM: "nope", SMTP_PORT: "0" }));

    expect(problemVariables(error)).toEqual(
      expect.arrayContaining(["SMTP_HOST", "EMAIL_FROM", "SMTP_PORT"]),
    );
  });

  it("a ConfigError message never contains any rejected value", () => {
    const rejected = [
      "rejected-origin.example/path",
      "rejected-from@@example",
      "rejected-port",
      "rejected-key",
      "rejected\nname",
    ];

    const error = loadError(
      envWith({
        DASHBOARD_ORIGIN: `https://${rejected[0] ?? ""}`,
        EMAIL_FROM: rejected[1],
        SMTP_PORT: rejected[2],
        EMAIL_PAYLOAD_KEY: rejected[3],
        EMAIL_FROM_NAME: rejected[4],
      }),
    );

    for (const value of rejected) {
      expect(error.message).not.toContain(value);
    }
    expect(error.message).not.toContain("pw-not-real");
  });
});

describe("anEmailWorkerConfig builder", () => {
  it("builds a valid config and lets a test override a variable", () => {
    expect(anEmailWorkerConfig().build().SMTP_HOST).toBe("localhost");
    expect(anEmailWorkerConfig().with({ SMTP_PORT: "2525" }).build().SMTP_PORT).toBe(2_525);
    expect(anEmailWorkerConfig().with({ SMTP_PORT: "2525" }).env()).toMatchObject({
      SMTP_PORT: "2525",
    });
  });
});
