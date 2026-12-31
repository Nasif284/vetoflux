import { inspect } from "node:util";
import { ConfigError, type Env } from "@vetoflux/config";
import { describe, expect, it } from "vitest";
import {
  keyBytes,
  loadControlPlaneConfig,
  policyEngineTlsFiles,
  trustedProxies,
} from "./control-plane-config.ts";

const DATABASE_URL = "postgres://s4_app:pw-not-real@localhost:5432/vf_control";

function validEnv(overrides: Record<string, string | undefined> = {}): Env {
  const env: Record<string, string | undefined> = {
    HOST: "127.0.0.1",
    PORT: "3000",
    DATABASE_URL,
    DASHBOARD_ORIGIN: "http://localhost:5173",
    TRUSTED_PROXY_CIDRS: "none",
    POLICY_ENGINE_ADDRESS: "127.0.0.1:50051",
    ACCESS_TOKEN_SIGNING_KEY: "ERERERERERERERERERERERERERERERERERERERERERE=",
    OAUTH_STATE_KEY: "IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiI=",
    EMAIL_PAYLOAD_KEY: "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM=",
    AGENT_KEY_HASH_KEY: "REREREREREREREREREREREREREREREREREREREREREQ=",
    LOCAL_KMS_KEY: "VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=",
    LOCAL_KMS_KEY_ID: "local-dev-1",
    GOOGLE_CLIENT_ID: "google-client-id-not-real",
    GOOGLE_CLIENT_SECRET: "google-secret-not-real",
    GOOGLE_REDIRECT_URI: "http://localhost:3000/api/v1/auth/google/callback",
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

const KEY_VARIABLES = [
  "ACCESS_TOKEN_SIGNING_KEY",
  "OAUTH_STATE_KEY",
  "EMAIL_PAYLOAD_KEY",
  "AGENT_KEY_HASH_KEY",
  "LOCAL_KMS_KEY",
] as const;

function base64OfBytes(length: number, fill: number): string {
  return Buffer.alloc(length, fill).toString("base64");
}

describe("loadControlPlaneConfig sign-in settings", () => {
  it.each([
    "ACCESS_TOKEN_SIGNING_KEY",
    "OAUTH_STATE_KEY",
    "EMAIL_PAYLOAD_KEY",
    "AGENT_KEY_HASH_KEY",
    "LOCAL_KMS_KEY",
    "LOCAL_KMS_KEY_ID",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
  ])("%s has no default: startup fails naming it", (name) => {
    const error = loadError(validEnv({ [name]: undefined }));

    expect(problemVariables(error)).toContain(name);
  });

  it("ACCESS_TOKEN_TTL_SECONDS defaults to 900", () => {
    const config = loadControlPlaneConfig(validEnv());

    expect(config.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
  });

  it.each(["59", "3601", "0", "-1", "abc", "15.5"])(
    "ACCESS_TOKEN_TTL_SECONDS refuses %j",
    (value) => {
      const error = loadError(validEnv({ ACCESS_TOKEN_TTL_SECONDS: value }));

      expect(problemVariables(error)).toContain("ACCESS_TOKEN_TTL_SECONDS");
    },
  );

  it.each(["60", "3600"])("ACCESS_TOKEN_TTL_SECONDS accepts the limit %s", (value) => {
    const config = loadControlPlaneConfig(validEnv({ ACCESS_TOKEN_TTL_SECONDS: value }));

    expect(config.ACCESS_TOKEN_TTL_SECONDS).toBe(Number(value));
  });

  it.each(KEY_VARIABLES)("%s refuses a key of 31 bytes or 33 bytes", (name) => {
    for (const length of [31, 33]) {
      const value = base64OfBytes(length, 0x41);

      const error = loadError(validEnv({ [name]: value }));

      expect(problemVariables(error)).toContain(name);
      expect(error.message).not.toContain(value);
    }
  });

  it.each(KEY_VARIABLES)("%s refuses an empty value", (name) => {
    const error = loadError(validEnv({ [name]: "" }));

    expect(problemVariables(error)).toContain(name);
  });

  it.each([
    ["base64url characters", "-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_8="],
    ["a space", "ERERERERERERERERERERERERERERERERER ERERERERE="],
    ["missing padding", "ERERERERERERERERERERERERERERERERERERERERERE"],
    ["a trailing newline", "ERERERERERERERERERERERERERERERERERERERERERE=\n"],
    ["a non-base64 character", "ERERERERERERERERERERERERERERERERERERERERER!="],
    ["extra padding", "ERERERERERERERERERERERERERERERERERERERERER==="],
    ["non-zero trailing bits", "ERERERERERERERERERERERERERERERERERERERERERF="],
  ])("each key refuses a value that is not canonical base64: %s", (_label, value) => {
    for (const name of KEY_VARIABLES) {
      const error = loadError(validEnv({ [name]: value }));

      expect(problemVariables(error)).toContain(name);
      expect(error.message).not.toContain(value.trim());
    }
  });

  it("two bad keys are both named in one ConfigError, without their values", () => {
    const badSigning = base64OfBytes(16, 0x42);
    const badState = "not_base64_at_all-";

    const error = loadError(
      validEnv({ ACCESS_TOKEN_SIGNING_KEY: badSigning, OAUTH_STATE_KEY: badState }),
    );

    expect(problemVariables(error)).toEqual(
      expect.arrayContaining(["ACCESS_TOKEN_SIGNING_KEY", "OAUTH_STATE_KEY"]),
    );
    expect(problemVariables(error)).not.toContain("EMAIL_PAYLOAD_KEY");
    expect(error.message).not.toContain(badSigning);
    expect(error.message).not.toContain(badState);
  });

  it("keyBytes returns exactly the 32 decoded bytes", () => {
    const config = loadControlPlaneConfig(
      validEnv({
        ACCESS_TOKEN_SIGNING_KEY: base64OfBytes(32, 0x01),
        OAUTH_STATE_KEY: base64OfBytes(32, 0x02),
        EMAIL_PAYLOAD_KEY: base64OfBytes(32, 0x03),
        AGENT_KEY_HASH_KEY: base64OfBytes(32, 0x04),
        LOCAL_KMS_KEY: base64OfBytes(32, 0x05),
      }),
    );

    expect(keyBytes(config, "ACCESS_TOKEN_SIGNING_KEY")).toEqual(new Uint8Array(32).fill(0x01));
    expect(keyBytes(config, "OAUTH_STATE_KEY")).toEqual(new Uint8Array(32).fill(0x02));
    expect(keyBytes(config, "EMAIL_PAYLOAD_KEY")).toEqual(new Uint8Array(32).fill(0x03));
    expect(keyBytes(config, "AGENT_KEY_HASH_KEY")).toEqual(new Uint8Array(32).fill(0x04));
    expect(keyBytes(config, "LOCAL_KMS_KEY")).toEqual(new Uint8Array(32).fill(0x05));
  });

  it("GOOGLE_REDIRECT_URI with http: is refused unless the host is localhost", () => {
    const error = loadError(
      validEnv({ GOOGLE_REDIRECT_URI: "http://app.example.com/api/v1/auth/google/callback" }),
    );

    expect(problemVariables(error)).toContain("GOOGLE_REDIRECT_URI");
    expect(error.message).not.toContain("app.example.com");
    expect(
      loadControlPlaneConfig(
        validEnv({ GOOGLE_REDIRECT_URI: "http://localhost:3000/api/v1/auth/google/callback" }),
      ).GOOGLE_REDIRECT_URI,
    ).toBe("http://localhost:3000/api/v1/auth/google/callback");
    expect(
      loadControlPlaneConfig(
        validEnv({ GOOGLE_REDIRECT_URI: "https://app.example.com/api/v1/auth/google/callback" }),
      ).GOOGLE_REDIRECT_URI,
    ).toBe("https://app.example.com/api/v1/auth/google/callback");
  });

  it("GOOGLE_REDIRECT_URI with http: is refused for a host that only starts with localhost", () => {
    const error = loadError(
      validEnv({ GOOGLE_REDIRECT_URI: "http://localhost.evil.example/callback" }),
    );

    expect(problemVariables(error)).toContain("GOOGLE_REDIRECT_URI");
    expect(error.message).not.toContain("evil.example");
  });

  it("GOOGLE_CLIENT_SECRET and the five keys print as [redacted]", () => {
    const config = loadControlPlaneConfig(validEnv());
    const printed = `${JSON.stringify(config)} ${inspect(config)}`;

    expect(printed).not.toContain("google-secret-not-real");
    for (const name of KEY_VARIABLES) {
      expect(printed).not.toContain(base64OfBytes(32, 0x11));
      expect(JSON.stringify(config)).toContain(`"${name}":"[redacted]"`);
    }
    expect(JSON.stringify(config)).toContain(`"GOOGLE_CLIENT_SECRET":"[redacted]"`);
  });

  it("the dropped lifetime variables are not in the loaded config", () => {
    const config = loadControlPlaneConfig(
      validEnv({ REFRESH_TOKEN_TTL_SECONDS: "100", EMAIL_VERIFY_TTL_SECONDS: "100" }),
    );

    expect(Object.keys(config)).not.toContain("REFRESH_TOKEN_TTL_SECONDS");
    expect(Object.keys(config)).not.toContain("EMAIL_VERIFY_TTL_SECONDS");
  });
});

describe("loadControlPlaneConfig agent-key and local KMS settings", () => {
  it("config refuses AGENT_KEY_HASH_KEY or LOCAL_KMS_KEY that is not base64 of 32 bytes", () => {
    const badValues = [base64OfBytes(16, 0x61), base64OfBytes(33, 0x62), "not_base64_at_all-"];

    for (const name of ["AGENT_KEY_HASH_KEY", "LOCAL_KMS_KEY"]) {
      for (const value of badValues) {
        const error = loadError(validEnv({ [name]: value }));

        expect(problemVariables(error)).toContain(name);
        expect(error.message).not.toContain(value);
      }
    }
  });

  it("config refuses a LOCAL_KMS_KEY_ID that does not start with local-", () => {
    const bad = [
      "kms-1",
      "",
      "LOCAL-1",
      "local-",
      "local-UPPER",
      `local-${"a".repeat(33)}`,
      "arn:aws:kms:eu-west-1:1:key/x",
    ];

    for (const value of bad) {
      const error = loadError(validEnv({ LOCAL_KMS_KEY_ID: value }));

      expect(problemVariables(error)).toContain("LOCAL_KMS_KEY_ID");
    }
    for (const value of ["local-1", `local-${"a".repeat(32)}`]) {
      expect(loadControlPlaneConfig(validEnv({ LOCAL_KMS_KEY_ID: value })).LOCAL_KMS_KEY_ID).toBe(
        value,
      );
    }
  });

  const keyPairs = KEY_VARIABLES.flatMap((first, index) =>
    KEY_VARIABLES.slice(index + 1).map((second) => [first, second] as const),
  );

  it("config refuses two equal keys among the five", () => {
    expect(() => loadControlPlaneConfig(validEnv())).not.toThrow();
    expect(keyPairs).toHaveLength(10);

    for (const [first, second] of keyPairs) {
      const shared = base64OfBytes(32, 0x77);

      const error = loadError(validEnv({ [first]: shared, [second]: shared }));

      expect(problemVariables(error)).toEqual(expect.arrayContaining([first, second]));
      expect(error.message).not.toContain(shared);
    }
  });
});

const TLS_VARIABLES = [
  "POLICY_ENGINE_CA_FILE",
  "POLICY_ENGINE_CERTIFICATE_FILE",
  "POLICY_ENGINE_PRIVATE_KEY_FILE",
] as const;

const TLS_DIRECTORY = "/etc/vetoflux/tls-not-real";

const TLS_FILES = {
  POLICY_ENGINE_CA_FILE: `${TLS_DIRECTORY}/ca.pem`,
  POLICY_ENGINE_CERTIFICATE_FILE: `${TLS_DIRECTORY}/client.pem`,
  POLICY_ENGINE_PRIVATE_KEY_FILE: `${TLS_DIRECTORY}/client.key`,
};

const NO_TLS_FILES = {
  POLICY_ENGINE_CA_FILE: "",
  POLICY_ENGINE_CERTIFICATE_FILE: "",
  POLICY_ENGINE_PRIVATE_KEY_FILE: "",
};

const LOCAL_ADDRESSES = ["localhost:50051", "127.0.0.1:50051", "[::1]:50051"];

const REMOTE_ADDRESS = "s2.internal:50051";

describe("loadControlPlaneConfig policy engine settings", () => {
  it("refuses to start with a remote S2 address and no TLS files", () => {
    const error = loadError(validEnv({ POLICY_ENGINE_ADDRESS: REMOTE_ADDRESS }));

    expect(problemVariables(error)).toEqual([...TLS_VARIABLES]);
    expect(error.message).not.toContain("s2.internal");
  });

  it("treats empty TLS file values as missing for a remote S2 address", () => {
    const error = loadError(validEnv({ POLICY_ENGINE_ADDRESS: REMOTE_ADDRESS, ...NO_TLS_FILES }));

    expect(problemVariables(error)).toEqual([...TLS_VARIABLES]);
  });

  it.each([
    "localhost.evil.example:50051",
    "127.0.0.1.evil.example:50051",
    "0.0.0.0:50051",
    "127.0.0.2:50051",
    "[::2]:50051",
  ])("needs TLS files for an address that only looks local: %s", (address) => {
    const error = loadError(validEnv({ POLICY_ENGINE_ADDRESS: address }));

    expect(problemVariables(error)).toEqual([...TLS_VARIABLES]);
    expect(error.message).not.toContain(address);
    expect(error.message).not.toContain("evil.example");
  });

  const partialSets = [
    ["POLICY_ENGINE_CA_FILE"],
    ["POLICY_ENGINE_CERTIFICATE_FILE"],
    ["POLICY_ENGINE_PRIVATE_KEY_FILE"],
    ["POLICY_ENGINE_CA_FILE", "POLICY_ENGINE_CERTIFICATE_FILE"],
    ["POLICY_ENGINE_CA_FILE", "POLICY_ENGINE_PRIVATE_KEY_FILE"],
    ["POLICY_ENGINE_CERTIFICATE_FILE", "POLICY_ENGINE_PRIVATE_KEY_FILE"],
  ] as const;

  it.each(
    [...LOCAL_ADDRESSES, REMOTE_ADDRESS].flatMap((address) =>
      partialSets.map((set) => [address, set.join(" and "), set] as const),
    ),
  )("for %s with only %s set, names the missing files", (address, _label, set) => {
    const present = Object.fromEntries(set.map((variable) => [variable, TLS_FILES[variable]]));
    const missing = TLS_VARIABLES.filter((variable) => !Object.hasOwn(present, variable));

    const error = loadError(validEnv({ POLICY_ENGINE_ADDRESS: address, ...present }));

    expect(problemVariables(error)).toEqual(missing);
    expect(error.message).not.toContain(address);
    expect(error.message).not.toContain(TLS_DIRECTORY);
  });

  it.each([undefined, ""])("has no default S2 address: refuses %j", (address) => {
    const error = loadError(validEnv({ POLICY_ENGINE_ADDRESS: address }));

    expect(problemVariables(error)).toContain("POLICY_ENGINE_ADDRESS");
  });

  it.each([
    ["no port", "s2.internal"],
    ["an empty port", "s2.internal:"],
    ["port 0", "s2.internal:0"],
    ["port 65536", "s2.internal:65536"],
    ["a port that is not a number", "s2.internal:grpc"],
    ["an http scheme", "http://localhost:50051"],
    ["a dns scheme", "dns:///localhost:50051"],
    ["a unix socket", "unix:/tmp/s2.sock"],
    ["a path", "s2.internal:50051/validate"],
    ["a comma-separated list", "s2.internal:50051,s2-b.internal:50051"],
    ["a space inside", "s2 .internal:50051"],
    ["a leading space", " s2.internal:50051"],
    ["a trailing newline", "s2.internal:50051\n"],
    ["an empty host", ":50051"],
    ["an unbracketed IPv6 address", "::1:50051"],
    ["a name in brackets", "[s2.internal]:50051"],
    ["an IPv4 address in brackets", "[127.0.0.1]:50051"],
    ["empty brackets", "[]:50051"],
  ])("refuses an S2 address with %s", (_label, address) => {
    // All TLS files are set, so the address is the only possible problem.
    const error = loadError(validEnv({ POLICY_ENGINE_ADDRESS: address, ...TLS_FILES }));

    expect(problemVariables(error)).toEqual(["POLICY_ENGINE_ADDRESS"]);
    expect(error.message).not.toContain(address);
    expect(error.message).not.toContain(TLS_DIRECTORY);
  });

  it.each(LOCAL_ADDRESSES)("accepts the local address %s without TLS files", (address) => {
    const config = loadControlPlaneConfig(validEnv({ POLICY_ENGINE_ADDRESS: address }));

    expect(config).toMatchObject({ POLICY_ENGINE_ADDRESS: address, ...NO_TLS_FILES });
    expect(policyEngineTlsFiles(config)).toBeNull();
  });

  it("loads empty TLS file values as none for a local address", () => {
    const config = loadControlPlaneConfig(validEnv(NO_TLS_FILES));

    expect(config).toMatchObject(NO_TLS_FILES);
    expect(policyEngineTlsFiles(config)).toBeNull();
  });

  it.each([
    ...LOCAL_ADDRESSES,
    REMOTE_ADDRESS,
    "policy-engine:1",
    "10.0.3.7:50051",
    "[fd00::7]:65535",
  ])("accepts %s with all three TLS files", (address) => {
    const config = loadControlPlaneConfig(
      validEnv({ POLICY_ENGINE_ADDRESS: address, ...TLS_FILES }),
    );

    expect(config).toMatchObject({ POLICY_ENGINE_ADDRESS: address, ...TLS_FILES });
    expect(policyEngineTlsFiles(config)).toEqual({
      ca: TLS_FILES.POLICY_ENGINE_CA_FILE,
      certificate: TLS_FILES.POLICY_ENGINE_CERTIFICATE_FILE,
      privateKey: TLS_FILES.POLICY_ENGINE_PRIVATE_KEY_FILE,
    });
  });
});
