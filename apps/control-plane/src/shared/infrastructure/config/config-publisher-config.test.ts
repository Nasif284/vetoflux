import { ConfigError, Secret, type Env } from "@vetoflux/config";
import { describe, expect, it } from "vitest";
import { aConfigPublisherConfig } from "../../../../test/builders/config-publisher-config.builder.ts";
import { loadConfigPublisherConfig, publisherKeyBytes } from "./config-publisher-config.ts";

const DATABASE_URL = "postgres://s4_publisher:pw-not-real@db.internal:5432/vf_control";
const REDIS_PASSWORD = "redis-pw-not-real";
const CREDENTIAL_KEY = Buffer.alloc(32, 0x44).toString("base64");
const GATEWAY_KEY = Buffer.alloc(32, 0x55).toString("base64");
const BASE_ENV: Record<string, string> = {
  CONFIG_PUBLISHER_DATABASE_URL: DATABASE_URL,
  REDIS_URL: "rediss://redis.internal:6379",
  REDIS_USERNAME: "s4_control",
  REDIS_PASSWORD,
  LOCAL_KMS_KEY: CREDENTIAL_KEY,
  LOCAL_KMS_KEY_ID: "local-dev-1",
  GATEWAY_LOCAL_KMS_KEY: GATEWAY_KEY,
  GATEWAY_LOCAL_KMS_KEY_ID: "local-gateway-1",
};
const KEY_VARIABLES = ["LOCAL_KMS_KEY", "GATEWAY_LOCAL_KMS_KEY"] as const;
const KEY_ID_VARIABLES = ["LOCAL_KMS_KEY_ID", "GATEWAY_LOCAL_KMS_KEY_ID"] as const;

function envWith(overrides: Record<string, string | undefined> = {}): Env {
  const env: Record<string, string | undefined> = { ...BASE_ENV, ...overrides };
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
}

function loadError(env: Env): ConfigError {
  try {
    loadConfigPublisherConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected loadConfigPublisherConfig to throw a ConfigError");
}

function problemVariables(error: ConfigError): string[] {
  return error.problems.map((problem) => problem.variable);
}

describe("loadConfigPublisherConfig", () => {
  it("publisher config refuses LOCAL_KMS_KEY equal to GATEWAY_LOCAL_KMS_KEY", () => {
    const error = loadError(envWith({ GATEWAY_LOCAL_KMS_KEY: CREDENTIAL_KEY }));

    expect(error.problems).toEqual(
      expect.arrayContaining([
        { variable: "LOCAL_KMS_KEY", rule: "must differ from GATEWAY_LOCAL_KMS_KEY" },
        { variable: "GATEWAY_LOCAL_KMS_KEY", rule: "must differ from LOCAL_KMS_KEY" },
      ]),
    );
    expect(error.problems).toHaveLength(2);
    expect(error.message).not.toContain(CREDENTIAL_KEY);
  });

  it("publisher config refuses redis: to a non-local host", () => {
    const error = loadError(envWith({ REDIS_URL: "redis://leak-host.example:6379" }));

    expect(problemVariables(error)).toEqual(["REDIS_URL"]);
    expect(error.message).not.toContain("leak-host.example");
  });

  it("publisher config refuses a GATEWAY_LOCAL_KMS_KEY_ID that does not start with local-", () => {
    const error = loadError(envWith({ GATEWAY_LOCAL_KMS_KEY_ID: "leak-id-1" }));

    expect(problemVariables(error)).toEqual(["GATEWAY_LOCAL_KMS_KEY_ID"]);
    expect(error.message).not.toContain("leak-id-1");
  });

  it("loads from an env that holds only the publisher's variables", () => {
    const config = loadConfigPublisherConfig(envWith());

    for (const secret of [
      config.CONFIG_PUBLISHER_DATABASE_URL,
      config.REDIS_PASSWORD,
      config.LOCAL_KMS_KEY,
      config.GATEWAY_LOCAL_KMS_KEY,
    ]) {
      expect(secret).toBeInstanceOf(Secret);
    }
    expect(config.CONFIG_PUBLISHER_DATABASE_URL.reveal()).toBe(DATABASE_URL);
    expect(config.REDIS_PASSWORD.reveal()).toBe(REDIS_PASSWORD);
    expect(config).toMatchObject({
      REDIS_URL: "rediss://redis.internal:6379",
      REDIS_USERNAME: "s4_control",
      LOCAL_KMS_KEY_ID: "local-dev-1",
      GATEWAY_LOCAL_KMS_KEY_ID: "local-gateway-1",
    });
  });

  it("applies the documented defaults", () => {
    expect(loadConfigPublisherConfig(envWith())).toMatchObject({
      CONFIG_PUBLISH_POLL_INTERVAL_MS: 500,
      CONFIG_RECONCILE_INTERVAL_MS: 60_000,
      REDIS_COMMAND_TIMEOUT_MS: 2_000,
      SHUTDOWN_GRACE_MS: 25_000,
      LOG_LEVEL: "info",
    });
  });

  it("holds none of the API's variables, even when they are in the environment", () => {
    const apiOnly = {
      DATABASE_URL: "postgres://s4_app:api-pw@localhost/vf_control",
      AGENT_KEY_HASH_KEY: Buffer.alloc(32, 0x66).toString("base64"),
      ACCESS_TOKEN_SIGNING_KEY: Buffer.alloc(32, 0x11).toString("base64"),
      EMAIL_PAYLOAD_KEY: Buffer.alloc(32, 0x33).toString("base64"),
      OAUTH_STATE_KEY: Buffer.alloc(32, 0x22).toString("base64"),
      GOOGLE_CLIENT_SECRET: "google-secret-not-real",
      EMAIL_WORKER_DATABASE_URL: "postgres://s4_system:worker-pw@localhost/vf_control",
    };

    const config = loadConfigPublisherConfig(envWith(apiOnly));

    for (const name of Object.keys(apiOnly)) {
      expect(Object.keys(config)).not.toContain(name);
    }
  });

  it("the config object never prints a secret", () => {
    const printed = JSON.stringify(loadConfigPublisherConfig(envWith()));

    for (const secret of [DATABASE_URL, REDIS_PASSWORD, CREDENTIAL_KEY, GATEWAY_KEY]) {
      expect(printed).not.toContain(secret);
    }
  });

  it.each([
    "CONFIG_PUBLISHER_DATABASE_URL",
    "REDIS_URL",
    "REDIS_USERNAME",
    "REDIS_PASSWORD",
    "LOCAL_KMS_KEY",
    "LOCAL_KMS_KEY_ID",
    "GATEWAY_LOCAL_KMS_KEY",
    "GATEWAY_LOCAL_KMS_KEY_ID",
  ])("requires %s", (variable) => {
    for (const missing of [undefined, ""]) {
      const error = loadError(envWith({ [variable]: missing }));

      expect(problemVariables(error)).toEqual([variable]);
      expect(error.message).not.toContain("pw-not-real");
    }
  });

  describe("REDIS_URL", () => {
    it.each([
      "redis://localhost:6379",
      "redis://127.0.0.1:6379",
      "redis://[::1]:6379",
      "rediss://redis.example:6379",
    ])("accepts %s", (url) => {
      expect(loadConfigPublisherConfig(envWith({ REDIS_URL: url })).REDIS_URL).toBe(url);
    });

    it.each([
      ["redis: to a host that only starts with localhost", "redis://localhost.evil.example"],
      ["redis: with no authority", "redis:localhost"],
      ["redis: with an empty host", "redis:///0"],
      ["rediss: with no host", "rediss:cache"],
      ["a username", "rediss://leak-user@redis.example:6379"],
      ["a password", "rediss://:leak-password@redis.example:6379"],
      ["another protocol", "https://leak-host.example"],
      ["not a URL", "leak-not-a-url"],
    ])("refuses %s, without printing it", (_label, url) => {
      const error = loadError(envWith({ REDIS_URL: url }));

      expect(problemVariables(error)).toEqual(["REDIS_URL"]);
      expect(error.message).not.toContain(url);
      expect(error.message).not.toMatch(/leak-(user|password|host)/);
    });
  });

  describe.each(KEY_VARIABLES)("%s", (variable) => {
    it.each([
      ["too short", "RERERERERERE"],
      ["33 bytes", Buffer.alloc(33, 0x44).toString("base64")],
      ["base64url instead of standard base64", `${"-_".repeat(21)}8=`],
      ["with a character outside the alphabet", `${"R".repeat(42)}!=`],
      ["without the padding", CREDENTIAL_KEY.slice(0, -1)],
      ["followed by a line feed", `${CREDENTIAL_KEY}\n`],
    ])("refuses a key that is %s, without printing it", (_label, value) => {
      const error = loadError(envWith({ [variable]: value }));

      expect(problemVariables(error)).toEqual([variable]);
      expect(error.message).not.toContain(value);
    });
  });

  describe.each(KEY_ID_VARIABLES)("%s", (variable) => {
    it.each(["local-a", `local-${"a".repeat(32)}`, "local-dev-2"])("accepts %s", (value) => {
      expect(loadConfigPublisherConfig(envWith({ [variable]: value }))).toMatchObject({
        [variable]: value,
      });
    });

    it.each([
      ["without the local- prefix", "kms-leak-id"],
      ["with nothing after the prefix", "local-"],
      ["too long", `local-${"a".repeat(33)}`],
      ["with an upper case letter", "local-Leak"],
      ["with an underscore", "local-leak_id"],
      ["with text before the prefix", "xlocal-leak"],
      ["with a trailing line feed", "local-leak\n"],
    ])("refuses an id %s, without printing it", (_label, value) => {
      const error = loadError(envWith({ [variable]: value }));

      expect(problemVariables(error)).toEqual([variable]);
      expect(error.message).not.toContain("leak");
    });
  });

  it("refuses the same key id for both keys and names both variables", () => {
    const error = loadError(
      envWith({ LOCAL_KMS_KEY_ID: "local-leak", GATEWAY_LOCAL_KMS_KEY_ID: "local-leak" }),
    );

    expect(problemVariables(error).sort()).toEqual([
      "GATEWAY_LOCAL_KMS_KEY_ID",
      "LOCAL_KMS_KEY_ID",
    ]);
    expect(error.message).not.toContain("leak");
  });

  describe.each([
    ["CONFIG_PUBLISH_POLL_INTERVAL_MS", 100, 10_000],
    ["CONFIG_RECONCILE_INTERVAL_MS", 10_000, 600_000],
    ["REDIS_COMMAND_TIMEOUT_MS", 100, 10_000],
    ["SHUTDOWN_GRACE_MS", 1_000, 120_000],
  ])("%s", (variable, min, max) => {
    it("accepts its minimum and maximum", () => {
      const low = loadConfigPublisherConfig(envWith({ [variable]: String(min) }));
      const high = loadConfigPublisherConfig(envWith({ [variable]: String(max) }));

      expect(low).toMatchObject({ [variable]: min });
      expect(high).toMatchObject({ [variable]: max });
    });

    it.each([
      ["below the minimum", String(min - 1)],
      ["above the maximum", String(max + 1)],
      ["not a whole number", "12abc"],
    ])("refuses a value %s", (_label, value) => {
      const error = loadError(envWith({ [variable]: value }));

      expect(problemVariables(error)).toEqual([variable]);
    });
  });

  describe("LOG_LEVEL", () => {
    it("is read when set and refuses an unknown level", () => {
      expect(loadConfigPublisherConfig(envWith({ LOG_LEVEL: "debug" })).LOG_LEVEL).toBe("debug");
      expect(problemVariables(loadError(envWith({ LOG_LEVEL: "loud" })))).toContain("LOG_LEVEL");
    });
  });

  it("reports every rule problem in one ConfigError", () => {
    const error = loadError(
      envWith({
        REDIS_URL: "redis://leak-host.example",
        GATEWAY_LOCAL_KMS_KEY: CREDENTIAL_KEY,
        LOCAL_KMS_KEY_ID: "leak-id-1",
        GATEWAY_LOCAL_KMS_KEY_ID: "leak-id-2",
      }),
    );

    expect(problemVariables(error).sort()).toEqual([
      "GATEWAY_LOCAL_KMS_KEY",
      "GATEWAY_LOCAL_KMS_KEY_ID",
      "LOCAL_KMS_KEY",
      "LOCAL_KMS_KEY_ID",
      "REDIS_URL",
    ]);
    expect(error.message).not.toMatch(/leak-|pw-not-real/);
    expect(error.message).not.toContain(CREDENTIAL_KEY);
  });

  it("reports every unparsable variable in one ConfigError, without any value", () => {
    const error = loadError(
      envWith({
        REDIS_PASSWORD: undefined,
        REDIS_URL: "http://leak-host.example",
        CONFIG_RECONCILE_INTERVAL_MS: "leak-interval",
      }),
    );

    expect(problemVariables(error).sort()).toEqual([
      "CONFIG_RECONCILE_INTERVAL_MS",
      "REDIS_PASSWORD",
      "REDIS_URL",
    ]);
    expect(error.message).not.toMatch(/leak-|pw-not-real/);
  });
});

describe("publisherKeyBytes", () => {
  it.each([
    ["LOCAL_KMS_KEY", 0x44],
    ["GATEWAY_LOCAL_KMS_KEY", 0x55],
  ] as const)("returns the 32 decoded bytes of %s", (variable, fill) => {
    const bytes = publisherKeyBytes(loadConfigPublisherConfig(envWith()), variable);

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect([...bytes]).toEqual(Array<number>(32).fill(fill));
  });
});

describe("aConfigPublisherConfig builder", () => {
  it("builds a valid config and lets a test override a variable", () => {
    const builder = aConfigPublisherConfig().with({ CONFIG_PUBLISH_POLL_INTERVAL_MS: "250" });

    expect(aConfigPublisherConfig().build().REDIS_USERNAME).toBe("s4_control");
    expect(builder.build().CONFIG_PUBLISH_POLL_INTERVAL_MS).toBe(250);
    expect(builder.env()).toMatchObject({ CONFIG_PUBLISH_POLL_INTERVAL_MS: "250" });
  });
});
