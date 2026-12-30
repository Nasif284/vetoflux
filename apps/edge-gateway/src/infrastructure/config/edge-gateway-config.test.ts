import { inspect } from "node:util";
import { ConfigError, Secret, type Env } from "@vetoflux/config";
import { describe, expect, it } from "vitest";
import { gatewayKeyBytes, loadEdgeGatewayConfig } from "./edge-gateway-config.ts";

const REDIS_PASSWORD = "redis-pw-not-real";
const AGENT_KEY_HASH_KEY = Buffer.alloc(32, 0x66).toString("base64");
const GATEWAY_KEY = Buffer.alloc(32, 0x55).toString("base64");
const SESSION_KEY = Buffer.alloc(32, 0x77).toString("base64");
const BASE_ENV: Record<string, string> = {
  HOST: "0.0.0.0",
  PORT: "8080",
  REDIS_URL: "rediss://redis.internal:6379",
  REDIS_USERNAME: "s1_gateway",
  REDIS_PASSWORD,
  AGENT_KEY_HASH_KEY,
  GATEWAY_LOCAL_KMS_KEY: GATEWAY_KEY,
  GATEWAY_LOCAL_KMS_KEY_ID: "local-gateway-1",
  MCP_SESSION_KEY: SESSION_KEY,
};
const KEY_VARIABLES = ["AGENT_KEY_HASH_KEY", "GATEWAY_LOCAL_KMS_KEY", "MCP_SESSION_KEY"] as const;

function envWith(overrides: Record<string, string | undefined> = {}): Env {
  const env: Record<string, string | undefined> = { ...BASE_ENV, ...overrides };
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
}

function loadError(env: Env): ConfigError {
  try {
    loadEdgeGatewayConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected loadEdgeGatewayConfig to throw a ConfigError");
}

function problemVariables(error: ConfigError): string[] {
  return error.problems.map((problem) => problem.variable);
}

describe("loadEdgeGatewayConfig", () => {
  it("refuses AGENT_KEY_HASH_KEY equal to GATEWAY_LOCAL_KMS_KEY and names both", () => {
    const error = loadError(envWith({ GATEWAY_LOCAL_KMS_KEY: AGENT_KEY_HASH_KEY }));

    expect(problemVariables(error).sort()).toEqual(["AGENT_KEY_HASH_KEY", "GATEWAY_LOCAL_KMS_KEY"]);
    expect(error.message).not.toContain(AGENT_KEY_HASH_KEY);
  });

  it.each([
    ["MCP_SESSION_KEY", "AGENT_KEY_HASH_KEY"],
    ["MCP_SESSION_KEY", "GATEWAY_LOCAL_KMS_KEY"],
  ] as const)("refuses %s equal to %s and names both", (first, second) => {
    const shared = BASE_ENV[second] ?? "";

    const error = loadError(envWith({ [first]: shared }));

    expect(error.problems).toHaveLength(2);
    expect(error.problems).toEqual(
      expect.arrayContaining([
        { variable: first, rule: `must differ from ${second}` },
        { variable: second, rule: `must differ from ${first}` },
      ]),
    );
    expect(error.message).not.toContain(shared);
  });

  it("names every equal pair when all three keys are one", () => {
    const error = loadError(
      envWith({
        GATEWAY_LOCAL_KMS_KEY: AGENT_KEY_HASH_KEY,
        MCP_SESSION_KEY: AGENT_KEY_HASH_KEY,
      }),
    );

    const pairs = KEY_VARIABLES.flatMap((variable) =>
      KEY_VARIABLES.filter((other) => other !== variable).map((other) => ({
        variable,
        rule: `must differ from ${other}`,
      })),
    );
    expect(error.problems).toHaveLength(pairs.length);
    expect(error.problems).toEqual(expect.arrayContaining(pairs));
    expect(error.message).not.toContain(AGENT_KEY_HASH_KEY);
  });

  it("refuses redis: to a non-local host", () => {
    const error = loadError(envWith({ REDIS_URL: "redis://leak-host.example:6379" }));

    expect(problemVariables(error)).toEqual(["REDIS_URL"]);
    expect(error.message).not.toContain("leak-host.example");
  });

  it.each([
    "HOST",
    "PORT",
    "REDIS_URL",
    "REDIS_USERNAME",
    "REDIS_PASSWORD",
    "AGENT_KEY_HASH_KEY",
    "GATEWAY_LOCAL_KMS_KEY",
    "GATEWAY_LOCAL_KMS_KEY_ID",
    "MCP_SESSION_KEY",
  ])("requires %s", (variable) => {
    for (const missing of [undefined, ""]) {
      const error = loadError(envWith({ [variable]: missing }));

      expect(problemVariables(error)).toEqual([variable]);
      expect(error.message).not.toContain("pw-not-real");
    }
  });

  it("loads every variable and wraps the secrets", () => {
    const config = loadEdgeGatewayConfig(envWith());

    for (const secret of [
      config.REDIS_PASSWORD,
      config.AGENT_KEY_HASH_KEY,
      config.GATEWAY_LOCAL_KMS_KEY,
      config.MCP_SESSION_KEY,
    ]) {
      expect(secret).toBeInstanceOf(Secret);
    }
    expect(config.REDIS_PASSWORD.reveal()).toBe(REDIS_PASSWORD);
    expect(config).toMatchObject({
      HOST: "0.0.0.0",
      PORT: 8080,
      REDIS_URL: "rediss://redis.internal:6379",
      REDIS_USERNAME: "s1_gateway",
      GATEWAY_LOCAL_KMS_KEY_ID: "local-gateway-1",
    });
  });

  it("applies the documented defaults", () => {
    expect(loadEdgeGatewayConfig(envWith())).toMatchObject({
      LOG_LEVEL: "info",
      SHUTDOWN_GRACE_MS: 30_000,
    });
  });

  it("does not copy variables outside its schema", () => {
    const others = {
      LOCAL_KMS_KEY: Buffer.alloc(32, 0x44).toString("base64"),
      DATABASE_URL: "postgres://s4_app:api-pw@localhost/vf_control",
    };

    const config = loadEdgeGatewayConfig(envWith(others));

    for (const name of Object.keys(others)) {
      expect(Object.keys(config)).not.toContain(name);
    }
  });

  it("the config object never prints a secret", () => {
    const config = loadEdgeGatewayConfig(envWith());
    const printed = `${JSON.stringify(config)}\n${inspect(config, { depth: 5 })}`;

    expect(config.MCP_SESSION_KEY).toBeInstanceOf(Secret);
    for (const secret of [REDIS_PASSWORD, AGENT_KEY_HASH_KEY, GATEWAY_KEY, SESSION_KEY]) {
      expect(printed).not.toContain(secret);
    }
  });

  describe("REDIS_URL", () => {
    it.each([
      "redis://localhost:6379",
      "redis://127.0.0.1:6379",
      "redis://[::1]:6379",
      "rediss://redis.example:6379",
    ])("accepts %s", (url) => {
      expect(loadEdgeGatewayConfig(envWith({ REDIS_URL: url })).REDIS_URL).toBe(url);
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
      ["31 bytes", Buffer.alloc(31, 0x44).toString("base64")],
      ["33 bytes", Buffer.alloc(33, 0x44).toString("base64")],
      ["base64url instead of standard base64", `${"-_".repeat(21)}8=`],
      ["with a character outside the alphabet", `${"R".repeat(42)}!=`],
      ["without the padding", GATEWAY_KEY.slice(0, -1)],
      ["followed by a line feed", `${GATEWAY_KEY}\n`],
    ])("refuses a key that is %s, without printing it", (_label, value) => {
      const error = loadError(envWith({ [variable]: value }));

      expect(problemVariables(error)).toEqual([variable]);
      expect(error.message).not.toContain(value);
    });
  });

  describe("GATEWAY_LOCAL_KMS_KEY_ID", () => {
    it.each(["local-a", `local-${"a".repeat(32)}`, "local-dev-2"])("accepts %s", (value) => {
      const config = loadEdgeGatewayConfig(envWith({ GATEWAY_LOCAL_KMS_KEY_ID: value }));

      expect(config.GATEWAY_LOCAL_KMS_KEY_ID).toBe(value);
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
      const error = loadError(envWith({ GATEWAY_LOCAL_KMS_KEY_ID: value }));

      expect(problemVariables(error)).toEqual(["GATEWAY_LOCAL_KMS_KEY_ID"]);
      expect(error.message).not.toContain("leak");
    });
  });

  describe.each([
    ["PORT", 1, 65_535],
    ["SHUTDOWN_GRACE_MS", 1_000, 120_000],
  ])("%s", (variable, min, max) => {
    it("accepts its minimum and maximum", () => {
      const low = loadEdgeGatewayConfig(envWith({ [variable]: String(min) }));
      const high = loadEdgeGatewayConfig(envWith({ [variable]: String(max) }));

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

  it("reads LOG_LEVEL and refuses an unknown level", () => {
    expect(loadEdgeGatewayConfig(envWith({ LOG_LEVEL: "debug" })).LOG_LEVEL).toBe("debug");
    expect(problemVariables(loadError(envWith({ LOG_LEVEL: "loud" })))).toEqual(["LOG_LEVEL"]);
  });

  it("reports every rule problem in one ConfigError, without any value", () => {
    const error = loadError(
      envWith({
        REDIS_URL: "redis://leak-host.example",
        GATEWAY_LOCAL_KMS_KEY: AGENT_KEY_HASH_KEY,
        GATEWAY_LOCAL_KMS_KEY_ID: "leak-id-1",
      }),
    );

    expect(problemVariables(error).sort()).toEqual([
      "AGENT_KEY_HASH_KEY",
      "GATEWAY_LOCAL_KMS_KEY",
      "GATEWAY_LOCAL_KMS_KEY_ID",
      "REDIS_URL",
    ]);
    expect(error.message).not.toMatch(/leak-|pw-not-real/);
    expect(error.message).not.toContain(AGENT_KEY_HASH_KEY);
  });

  it("reports every unparsable variable in one ConfigError, without any value", () => {
    const error = loadError(
      envWith({
        REDIS_PASSWORD: undefined,
        REDIS_URL: "http://leak-host.example",
        SHUTDOWN_GRACE_MS: "leak-grace",
      }),
    );

    expect(problemVariables(error).sort()).toEqual([
      "REDIS_PASSWORD",
      "REDIS_URL",
      "SHUTDOWN_GRACE_MS",
    ]);
    expect(error.message).not.toMatch(/leak-|pw-not-real/);
  });
});

describe("gatewayKeyBytes", () => {
  it.each([
    ["AGENT_KEY_HASH_KEY", 0x66],
    ["GATEWAY_LOCAL_KMS_KEY", 0x55],
    ["MCP_SESSION_KEY", 0x77],
  ] as const)("returns the 32 decoded bytes of %s", (variable, fill) => {
    const bytes = gatewayKeyBytes(loadEdgeGatewayConfig(envWith()), variable);

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect([...bytes]).toEqual(Array<number>(32).fill(fill));
  });
});
