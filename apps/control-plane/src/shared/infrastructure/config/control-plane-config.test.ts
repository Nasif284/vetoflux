import { inspect } from "node:util";
import { ConfigError, type Env } from "@vetoflux/config";
import { describe, expect, it } from "vitest";
import { loadControlPlaneConfig, trustedProxies } from "./control-plane-config.ts";

const DATABASE_URL = "postgres://s4_app:pw-not-real@localhost:5432/vf_control";

function validEnv(overrides: Record<string, string | undefined> = {}): Env {
  const env: Record<string, string | undefined> = {
    HOST: "127.0.0.1",
    PORT: "3000",
    DATABASE_URL,
    DASHBOARD_ORIGIN: "http://localhost:5173",
    TRUSTED_PROXY_CIDRS: "none",
    ...overrides,
  };
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
}

function loadError(env: Env): ConfigError {
  try {
    loadControlPlaneConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected loadControlPlaneConfig to throw a ConfigError");
}

function problemVariables(error: ConfigError): string[] {
  return error.problems.map((problem) => problem.variable);
}

describe("loadControlPlaneConfig", () => {
  it("startup fails when DATABASE_URL is missing, naming the variable but no value", () => {
    const env = validEnv({ DATABASE_URL: undefined, EXTRA_VALUE: "unrelated-value-123" });

    const error = loadError(env);

    expect(problemVariables(error)).toContain("DATABASE_URL");
    expect(error.message).not.toContain("pw-not-real");
    expect(error.message).not.toContain("unrelated-value-123");
    expect(error.message).not.toContain("127.0.0.1");
    expect(error.message).not.toContain("localhost");
  });

  it("DASHBOARD_ORIGIN with http: is refused unless the host is localhost", () => {
    const error = loadError(validEnv({ DASHBOARD_ORIGIN: "http://app.example.com" }));

    expect(problemVariables(error)).toContain("DASHBOARD_ORIGIN");
    expect(error.message).not.toContain("app.example.com");
    expect(
      loadControlPlaneConfig(validEnv({ DASHBOARD_ORIGIN: "http://localhost:5173" })),
    ).toMatchObject({ DASHBOARD_ORIGIN: "http://localhost:5173" });
    expect(
      loadControlPlaneConfig(validEnv({ DASHBOARD_ORIGIN: "https://app.example.com" })),
    ).toMatchObject({ DASHBOARD_ORIGIN: "https://app.example.com" });
  });

  it("DASHBOARD_ORIGIN with http: is refused for a host that only starts with localhost", () => {
    const error = loadError(validEnv({ DASHBOARD_ORIGIN: "http://localhost.evil.example" }));

    expect(problemVariables(error)).toContain("DASHBOARD_ORIGIN");
    expect(error.message).not.toContain("evil.example");
  });

  it.each([
    "https://app.example.com/",
    "https://app.example.com/app",
    "https://app.example.com?x=1",
  ])("DASHBOARD_ORIGIN with a path or trailing slash is refused: %s", (origin) => {
    const error = loadError(validEnv({ DASHBOARD_ORIGIN: origin }));

    expect(problemVariables(error)).toContain("DASHBOARD_ORIGIN");
    expect(error.message).not.toContain("app.example.com");
  });

  it("TRUSTED_PROXY_CIDRS has no default", () => {
    const error = loadError(validEnv({ TRUSTED_PROXY_CIDRS: undefined }));

    expect(problemVariables(error)).toContain("TRUSTED_PROXY_CIDRS");
  });

  it.each(["10.0.0.0/33", "not-an-ip", "10.0.0.0/8,", "10.0.0.0/x", "::1/129", ""])(
    "TRUSTED_PROXY_CIDRS refuses %j",
    (value) => {
      const error = loadError(validEnv({ TRUSTED_PROXY_CIDRS: value }));

      expect(problemVariables(error)).toContain("TRUSTED_PROXY_CIDRS");
    },
  );

  it.each(["0.0.0.0/0", "::/0", "10.0.0.0/8,0.0.0.0/0"])(
    "TRUSTED_PROXY_CIDRS refuses %j, which would trust every peer",
    (value) => {
      const error = loadError(validEnv({ TRUSTED_PROXY_CIDRS: value }));

      expect(problemVariables(error)).toContain("TRUSTED_PROXY_CIDRS");
    },
  );

  it("TRUSTED_PROXY_CIDRS none trusts no proxy", () => {
    const config = loadControlPlaneConfig(validEnv({ TRUSTED_PROXY_CIDRS: "none" }));

    expect(trustedProxies(config)).toEqual([]);
  });

  it("TRUSTED_PROXY_CIDRS accepts addresses and CIDRs, comma separated", () => {
    const config = loadControlPlaneConfig(
      validEnv({ TRUSTED_PROXY_CIDRS: "10.0.0.0/16, 10.1.2.3,fd00::/8" }),
    );

    expect(trustedProxies(config)).toEqual(["10.0.0.0/16", "10.1.2.3", "fd00::/8"]);
  });

  it.each(["HOST", "PORT"])("%s has no default", (name) => {
    const error = loadError(validEnv({ [name]: undefined }));

    expect(problemVariables(error)).toContain(name);
  });

  it("BODY_LIMIT_BYTES above 4 MiB is refused", () => {
    const error = loadError(validEnv({ BODY_LIMIT_BYTES: String(4 * 1024 * 1024 + 1) }));

    expect(problemVariables(error)).toContain("BODY_LIMIT_BYTES");
    expect(
      loadControlPlaneConfig(validEnv({ BODY_LIMIT_BYTES: String(4 * 1024 * 1024) }))
        .BODY_LIMIT_BYTES,
    ).toBe(4 * 1024 * 1024);
  });

  it("the loaded config prints DATABASE_URL as [redacted]", () => {
    const config = loadControlPlaneConfig(validEnv());

    expect(JSON.stringify(config)).toContain("[redacted]");
    expect(JSON.stringify(config)).not.toContain("pw-not-real");
    expect(inspect(config)).toContain("[redacted]");
    expect(inspect(config)).not.toContain("pw-not-real");
    expect(config.DATABASE_URL.reveal()).toBe(DATABASE_URL);
  });

  it("defaults apply when optional variables are absent", () => {
    const config = loadControlPlaneConfig(validEnv());

    expect(config).toMatchObject({
      LOG_LEVEL: "info",
      BODY_LIMIT_BYTES: 65536,
      REQUEST_TIMEOUT_MS: 30000,
      KEEP_ALIVE_TIMEOUT_MS: 65000,
      SHUTDOWN_GRACE_MS: 25000,
      READINESS_TIMEOUT_MS: 1000,
    });
  });

  it("variables outside the schema are not copied", () => {
    const config = loadControlPlaneConfig(validEnv({ EXTRA_VALUE: "unrelated-value-123" }));

    expect(Object.keys(config)).not.toContain("EXTRA_VALUE");
  });
});
