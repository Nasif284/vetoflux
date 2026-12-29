import { ConfigError, Secret, type Env } from "@vetoflux/config";
import { describe, expect, it } from "vitest";
import { anOutboxRelayConfig } from "../../../../test/builders/outbox-relay-config.builder.ts";
import { KafkaSecurityModes, kafkaBrokers, loadOutboxRelayConfig } from "./outbox-relay-config.ts";

const DATABASE_URL = "postgres://s4_relay:pw-not-real@db.internal:5432/vf_control";
const SASL_USERNAME = "leak-sasl-user";
const SASL_PASSWORD = "kafka-pw-not-real";
const BASE_ENV: Record<string, string> = {
  OUTBOX_RELAY_DATABASE_URL: DATABASE_URL,
  KAFKA_BROKERS: "b-1.kafka.internal:9096,b-2.kafka.internal:9096",
  KAFKA_SASL_USERNAME: SASL_USERNAME,
  KAFKA_SASL_PASSWORD: SASL_PASSWORD,
};
const LOCAL_PLAINTEXT: Record<string, string | undefined> = {
  KAFKA_BROKERS: "localhost:9092",
  KAFKA_SECURITY: "plaintext",
  KAFKA_SASL_USERNAME: undefined,
  KAFKA_SASL_PASSWORD: undefined,
};
const CREDENTIAL_VARIABLES = ["KAFKA_SASL_USERNAME", "KAFKA_SASL_PASSWORD"] as const;

function envWith(overrides: Record<string, string | undefined> = {}): Env {
  const env: Record<string, string | undefined> = { ...BASE_ENV, ...overrides };
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
}

function localEnvWith(overrides: Record<string, string | undefined> = {}): Env {
  return envWith({ ...LOCAL_PLAINTEXT, ...overrides });
}

function loadError(env: Env): ConfigError {
  try {
    loadOutboxRelayConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected loadOutboxRelayConfig to throw a ConfigError");
}

function problemVariables(error: ConfigError): string[] {
  return error.problems.map((problem) => problem.variable);
}

function expectNoValues(error: ConfigError): void {
  expect(error.message).not.toMatch(/leak-|pw-not-real|db\.internal|kafka\.internal/);
}

describe("loadOutboxRelayConfig", () => {
  it("refuses plaintext when any broker is not local", () => {
    for (const brokers of [
      "leak-host.example:9092",
      "localhost:9092,leak-host.example:9092",
      "leak-host.example:9092,127.0.0.1:9092",
      "[::1]:9092,[2001:db8::1]:9092",
      "localhost.evil.example:9092",
      "127.0.0.1.evil.example:9092",
      "127.0.0.2:9092",
    ]) {
      const error = loadError(localEnvWith({ KAFKA_BROKERS: brokers }));

      expect(problemVariables(error), brokers).toEqual(["KAFKA_SECURITY"]);
      expect(error.message).not.toMatch(/leak-host|evil\.example|2001:db8|127\.0\.0\.2/);
    }
  });

  it("refuses sasl_ssl without a username or a password", () => {
    for (const security of [undefined, "", "sasl_ssl"]) {
      for (const variable of CREDENTIAL_VARIABLES) {
        for (const missing of [undefined, ""]) {
          const error = loadError(envWith({ KAFKA_SECURITY: security, [variable]: missing }));

          expect(problemVariables(error)).toEqual([variable]);
          expectNoValues(error);
        }
      }
      const error = loadError(
        envWith({
          KAFKA_SECURITY: security,
          KAFKA_SASL_USERNAME: undefined,
          KAFKA_SASL_PASSWORD: undefined,
        }),
      );

      expect(problemVariables(error).sort()).toEqual([
        "KAFKA_SASL_PASSWORD",
        "KAFKA_SASL_USERNAME",
      ]);
    }
  });

  it("refuses a broker without a port", () => {
    for (const brokers of [
      "leak-host.example",
      "leak-host.example:",
      "localhost:9092,leak-host.example",
      "[::1]",
      "[::1]:",
    ]) {
      const error = loadError(envWith({ KAFKA_BROKERS: brokers }));

      expect(problemVariables(error), brokers).toEqual(["KAFKA_BROKERS"]);
      expect(error.message).not.toContain("leak-host");
    }
  });

  it("a config error never contains the password", () => {
    const envs = [
      localEnvWith({ KAFKA_SASL_PASSWORD: SASL_PASSWORD }),
      envWith({ KAFKA_SASL_USERNAME: undefined }),
      envWith({ KAFKA_BROKERS: `leak-user:${SASL_PASSWORD}@leak-host.example:9092` }),
      envWith({ KAFKA_SECURITY: SASL_PASSWORD }),
      envWith({ KAFKA_DELIVERY_TIMEOUT_MS: SASL_PASSWORD }),
      envWith({ KAFKA_SECURITY: "plaintext" }),
    ];

    for (const env of envs) {
      const error = loadError(env);

      expectNoValues(error);
      expect(error.message).not.toContain(DATABASE_URL);
      expect(JSON.stringify(error.problems)).not.toContain(SASL_PASSWORD);
    }
  });

  it("loads from an env that holds only the relay's variables", () => {
    const config = loadOutboxRelayConfig(envWith());

    for (const secret of [
      config.OUTBOX_RELAY_DATABASE_URL,
      config.KAFKA_SASL_USERNAME,
      config.KAFKA_SASL_PASSWORD,
    ]) {
      expect(secret).toBeInstanceOf(Secret);
    }
    expect(config.OUTBOX_RELAY_DATABASE_URL.reveal()).toBe(DATABASE_URL);
    expect(config.KAFKA_SASL_USERNAME?.reveal()).toBe(SASL_USERNAME);
    expect(config.KAFKA_SASL_PASSWORD?.reveal()).toBe(SASL_PASSWORD);
    expect(config.KAFKA_BROKERS).toBe(BASE_ENV.KAFKA_BROKERS);
  });

  it("applies the documented defaults", () => {
    expect(loadOutboxRelayConfig(envWith())).toMatchObject({
      LOG_LEVEL: "info",
      KAFKA_SECURITY: "sasl_ssl",
      KAFKA_DELIVERY_TIMEOUT_MS: 5_000,
      OUTBOX_RELAY_POLL_INTERVAL_MS: 500,
      BUILD_VERSION: "dev",
      SHUTDOWN_GRACE_MS: 25_000,
    });
  });

  it("reads BUILD_VERSION when set", () => {
    expect(loadOutboxRelayConfig(envWith({ BUILD_VERSION: "1.2.3" })).BUILD_VERSION).toBe("1.2.3");
  });

  it("has exactly two security modes", () => {
    expect(KafkaSecurityModes).toEqual({ PLAINTEXT: "plaintext", SASL_SSL: "sasl_ssl" });
  });

  it("holds none of the API's variables, even when they are in the environment", () => {
    const apiOnly = {
      DATABASE_URL: "postgres://s4_app:api-pw@localhost/vf_control",
      EMAIL_WORKER_DATABASE_URL: "postgres://s4_system:worker-pw@localhost/vf_control",
      CONFIG_PUBLISHER_DATABASE_URL: "postgres://s4_publisher:pub-pw@localhost/vf_control",
      REDIS_PASSWORD: "redis-pw-not-real",
      LOCAL_KMS_KEY: Buffer.alloc(32, 0x44).toString("base64"),
      ACCESS_TOKEN_SIGNING_KEY: Buffer.alloc(32, 0x11).toString("base64"),
      GOOGLE_CLIENT_SECRET: "google-secret-not-real",
    };

    const config = loadOutboxRelayConfig(envWith(apiOnly));

    for (const name of Object.keys(apiOnly)) {
      expect(Object.keys(config)).not.toContain(name);
    }
  });

  it("the config object never prints a secret", () => {
    const printed = JSON.stringify(loadOutboxRelayConfig(envWith()));

    for (const secret of [DATABASE_URL, SASL_USERNAME, SASL_PASSWORD]) {
      expect(printed).not.toContain(secret);
    }
  });

  it.each(["OUTBOX_RELAY_DATABASE_URL", "KAFKA_BROKERS"])("requires %s", (variable) => {
    for (const missing of [undefined, ""]) {
      const error = loadError(envWith({ [variable]: missing }));

      expect(problemVariables(error)).toEqual([variable]);
      expectNoValues(error);
    }
  });

  describe("KAFKA_SECURITY", () => {
    it.each([
      "localhost:9092",
      "127.0.0.1:9092",
      "[::1]:9092",
      "localhost:9092,127.0.0.1:9093,[::1]:9094",
    ])("accepts plaintext for %s", (brokers) => {
      const config = loadOutboxRelayConfig(localEnvWith({ KAFKA_BROKERS: brokers }));

      expect(config.KAFKA_SECURITY).toBe("plaintext");
      expect(config.KAFKA_SASL_USERNAME).toBeNull();
      expect(config.KAFKA_SASL_PASSWORD).toBeNull();
    });

    it("counts empty credentials as unset with plaintext", () => {
      const config = loadOutboxRelayConfig(
        localEnvWith({ KAFKA_SASL_USERNAME: "", KAFKA_SASL_PASSWORD: "" }),
      );

      expect(config.KAFKA_SASL_USERNAME).toBeNull();
      expect(config.KAFKA_SASL_PASSWORD).toBeNull();
    });

    it.each(CREDENTIAL_VARIABLES)("refuses %s with plaintext", (variable) => {
      const error = loadError(localEnvWith({ [variable]: "leak-credential" }));

      expect(problemVariables(error)).toEqual([variable]);
      expectNoValues(error);
    });

    it("names both credentials when both are set with plaintext", () => {
      const error = loadError(
        localEnvWith({ KAFKA_SASL_USERNAME: SASL_USERNAME, KAFKA_SASL_PASSWORD: SASL_PASSWORD }),
      );

      expect(problemVariables(error).sort()).toEqual([
        "KAFKA_SASL_PASSWORD",
        "KAFKA_SASL_USERNAME",
      ]);
      expectNoValues(error);
    });

    it("needs credentials for local brokers when unset", () => {
      const error = loadError(localEnvWith({ KAFKA_SECURITY: undefined }));

      expect(problemVariables(error).sort()).toEqual([
        "KAFKA_SASL_PASSWORD",
        "KAFKA_SASL_USERNAME",
      ]);
    });

    it.each(["ssl", "PLAINTEXT", "sasl_plaintext", "leak-mode"])("refuses %s", (mode) => {
      const error = loadError(envWith({ KAFKA_SECURITY: mode }));

      expect(problemVariables(error)).toContain("KAFKA_SECURITY");
      expectNoValues(error);
    });
  });

  describe("KAFKA_BROKERS", () => {
    const tenBrokers = Array.from({ length: 10 }, (_, i) => `b-${String(i)}.example:9092`);

    it.each([
      ["one broker", "kafka.example:9092"],
      ["the lowest port", "kafka.example:1"],
      ["the highest port", "kafka.example:65535"],
      ["an IPv4 address", "10.0.0.5:9092"],
      ["a bracketed IPv6 address", "[2001:db8::1]:9092"],
      ["ten brokers", tenBrokers.join(",")],
    ])("accepts %s", (_label, brokers) => {
      expect(loadOutboxRelayConfig(envWith({ KAFKA_BROKERS: brokers })).KAFKA_BROKERS).toBe(
        brokers,
      );
    });

    it.each([
      ["an empty host", ":9092"],
      ["empty brackets", "[]:9092"],
      ["only a comma", ","],
      ["an empty entry", "leak-a:9092,,leak-b:9092"],
      ["a leading comma", ",leak-a:9092"],
      ["a trailing comma", "leak-a:9092,"],
      ["port 0", "leak-a:0"],
      ["port 65536", "leak-a:65536"],
      ["a port with letters", "leak-a:9092abc"],
      ["a signed port", "leak-a:+9092"],
      ["a negative port", "leak-a:-1"],
      ["a port in exponent form", "leak-a:9e3"],
      ["a port in hexadecimal", "leak-a:0x2384"],
      ["a fractional port", "leak-a:9092.5"],
      ["eleven brokers", [...tenBrokers, "leak-a:9092"].join(",")],
      ["a scheme", "kafka://leak-a:9092"],
      ["userinfo", "leak-user:leak-pw@leak-a:9092"],
      ["a username", "leak-user@leak-a:9092"],
      ["a leading space", " leak-a:9092"],
      ["a space after a comma", "leak-a:9092, leak-b:9092"],
      ["a space in a host", "leak a:9092"],
      ["a tab", "leak-a:9092\t"],
      ["a trailing line feed", "leak-a:9092\n"],
      ["unbracketed IPv6", "::1:9092"],
      ["a longer unbracketed IPv6", "2001:db8::1:9092"],
      ["brackets without a port separator", "[::1]9092"],
      ["an unclosed bracket", "[::1:9092"],
    ])("refuses %s, without printing it", (_label, brokers) => {
      const error = loadError(envWith({ KAFKA_BROKERS: brokers }));

      expect(problemVariables(error)).toEqual(["KAFKA_BROKERS"]);
      expect(error.message).not.toContain("leak");
    });

    it("gives no KAFKA_SECURITY problem for a list it cannot parse", () => {
      const error = loadError(localEnvWith({ KAFKA_BROKERS: "leak-host.example" }));

      expect(problemVariables(error)).toEqual(["KAFKA_BROKERS"]);
    });
  });

  describe.each([
    ["KAFKA_DELIVERY_TIMEOUT_MS", 1_000, 10_000],
    ["OUTBOX_RELAY_POLL_INTERVAL_MS", 100, 10_000],
    ["SHUTDOWN_GRACE_MS", 1_000, 120_000],
  ])("%s", (variable, min, max) => {
    it("accepts its minimum and maximum", () => {
      const low = loadOutboxRelayConfig(envWith({ [variable]: String(min) }));
      const high = loadOutboxRelayConfig(envWith({ [variable]: String(max) }));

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
      expect(loadOutboxRelayConfig(envWith({ LOG_LEVEL: "debug" })).LOG_LEVEL).toBe("debug");
      expect(problemVariables(loadError(envWith({ LOG_LEVEL: "loud" })))).toContain("LOG_LEVEL");
    });
  });

  it("reports schema problems and rule problems in one ConfigError, without any value", () => {
    const error = loadError(
      envWith({
        OUTBOX_RELAY_DATABASE_URL: undefined,
        KAFKA_BROKERS: "leak-host.example:9092",
        KAFKA_SECURITY: "plaintext",
        KAFKA_DELIVERY_TIMEOUT_MS: "leak-timeout",
      }),
    );

    expect(problemVariables(error).sort()).toEqual([
      "KAFKA_DELIVERY_TIMEOUT_MS",
      "KAFKA_SASL_PASSWORD",
      "KAFKA_SASL_USERNAME",
      "KAFKA_SECURITY",
      "OUTBOX_RELAY_DATABASE_URL",
    ]);
    expectNoValues(error);
  });
});

describe("kafkaBrokers", () => {
  it("returns each host and port, with IPv6 brackets removed", () => {
    const config = loadOutboxRelayConfig(
      envWith({ KAFKA_BROKERS: "kafka.example:9096,127.0.0.1:1,[::1]:65535" }),
    );

    expect(kafkaBrokers(config)).toEqual([
      { host: "kafka.example", port: 9_096 },
      { host: "127.0.0.1", port: 1 },
      { host: "::1", port: 65_535 },
    ]);
  });
});

describe("anOutboxRelayConfig builder", () => {
  it("builds a valid local config and lets a test override a variable", () => {
    const builder = anOutboxRelayConfig().with({ OUTBOX_RELAY_POLL_INTERVAL_MS: "250" });

    expect(anOutboxRelayConfig().build()).toMatchObject({
      KAFKA_BROKERS: "localhost:9092",
      KAFKA_SECURITY: "plaintext",
    });
    expect(builder.build().OUTBOX_RELAY_POLL_INTERVAL_MS).toBe(250);
    expect(builder.env()).toMatchObject({ OUTBOX_RELAY_POLL_INTERVAL_MS: "250" });
  });
});
