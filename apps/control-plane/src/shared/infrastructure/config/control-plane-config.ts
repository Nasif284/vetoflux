import { isIP } from "node:net";
import {
  ConfigError,
  field,
  loadConfig,
  type Config,
  type ConfigProblem,
  type Env,
} from "@vetoflux/config";
import { constantTimeEqual } from "@vetoflux/crypto";
import { LOG_LEVELS } from "@vetoflux/logger";
import { dashboardOriginRule, decodeKey, KEY_RULE } from "./config-checks.ts";

export const controlPlaneConfigSchema = {
  HOST: field.string(),
  PORT: field.int({ min: 1, max: 65_535 }),
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  DATABASE_URL: field.secret(),
  DASHBOARD_ORIGIN: field.url({ protocols: ["https:", "http:"] }),
  TRUSTED_PROXY_CIDRS: field.string(),
  BODY_LIMIT_BYTES: field.int({ min: 1_024, max: 4_194_304, default: 65_536 }),
  REQUEST_TIMEOUT_MS: field.int({ min: 1_000, max: 120_000, default: 30_000 }),
  KEEP_ALIVE_TIMEOUT_MS: field.int({ min: 1_000, max: 300_000, default: 65_000 }),
  SHUTDOWN_GRACE_MS: field.int({ min: 1_000, max: 120_000, default: 25_000 }),
  READINESS_TIMEOUT_MS: field.int({ min: 100, max: 5_000, default: 1_000 }),
  ACCESS_TOKEN_SIGNING_KEY: field.secret(),
  OAUTH_STATE_KEY: field.secret(),
  EMAIL_PAYLOAD_KEY: field.secret(),
  GOOGLE_CLIENT_ID: field.string(),
  GOOGLE_CLIENT_SECRET: field.secret(),
  GOOGLE_REDIRECT_URI: field.url({ protocols: ["https:", "http:"] }),
  ACCESS_TOKEN_TTL_SECONDS: field.int({ min: 60, max: 3_600, default: 900 }),
  AGENT_KEY_HASH_KEY: field.secret(),
  LOCAL_KMS_KEY: field.secret(),
  LOCAL_KMS_KEY_ID: field.string(),
};

export type KeyVariable =
  | "ACCESS_TOKEN_SIGNING_KEY"
  | "OAUTH_STATE_KEY"
  | "EMAIL_PAYLOAD_KEY"
  | "AGENT_KEY_HASH_KEY"
  | "LOCAL_KMS_KEY";

const KEY_VARIABLES: readonly KeyVariable[] = [
  "ACCESS_TOKEN_SIGNING_KEY",
  "OAUTH_STATE_KEY",
  "EMAIL_PAYLOAD_KEY",
  "AGENT_KEY_HASH_KEY",
  "LOCAL_KMS_KEY",
];

// Stored as kek_id on every credential row, so the prefix says the row was wrapped locally.
const LOCAL_KMS_KEY_ID_PATTERN = /^local-[a-z0-9-]{1,32}$/;

export type ControlPlaneConfig = Config<typeof controlPlaneConfigSchema>;

export function loadControlPlaneConfig(env: Env): ControlPlaneConfig {
  const config = loadConfig(controlPlaneConfigSchema, env);
  checkDashboardOrigin(config.DASHBOARD_ORIGIN);
  checkGoogleRedirectUri(config.GOOGLE_REDIRECT_URI);
  parseTrustedProxies(config.TRUSTED_PROXY_CIDRS);
  checkKeys(config);
  checkLocalKmsKeyId(config.LOCAL_KMS_KEY_ID);
  return config;
}

export function keyBytes(config: ControlPlaneConfig, variable: KeyVariable): Uint8Array {
  const bytes = decodeKey(config[variable].reveal());
  if (bytes === null) {
    throw new ConfigError([{ variable, rule: KEY_RULE }]);
  }
  return bytes;
}

function checkKeys(config: ControlPlaneConfig): void {
  const problems: ConfigProblem[] = [];
  const decoded = new Map<KeyVariable, Uint8Array>();
  for (const variable of KEY_VARIABLES) {
    try {
      decoded.set(variable, keyBytes(config, variable));
    } catch (error) {
      if (!(error instanceof ConfigError)) {
        throw error;
      }
      problems.push(...error.problems);
    }
  }
  if (problems.length > 0) {
    throw new ConfigError(problems);
  }
  checkKeysDiffer(decoded);
}

// Security: one key, one purpose; a reused key would let one feature's output pass in another.
function checkKeysDiffer(decoded: ReadonlyMap<KeyVariable, Uint8Array>): void {
  const entries = [...decoded];
  const problems: ConfigProblem[] = [];
  for (const [index, [variable, bytes]] of entries.entries()) {
    for (const [otherVariable, otherBytes] of entries.slice(index + 1)) {
      if (constantTimeEqual(bytes, otherBytes)) {
        problems.push(
          { variable, rule: `must differ from ${otherVariable}` },
          { variable: otherVariable, rule: `must differ from ${variable}` },
        );
      }
    }
  }
  if (problems.length > 0) {
    throw new ConfigError(problems);
  }
}

function checkLocalKmsKeyId(value: string): void {
  if (!LOCAL_KMS_KEY_ID_PATTERN.test(value)) {
    throw new ConfigError([
      { variable: "LOCAL_KMS_KEY_ID", rule: "must match ^local-[a-z0-9-]{1,32}$" },
    ]);
  }
}

function checkGoogleRedirectUri(value: string): void {
  const url = new URL(value);
  if (url.protocol === "http:" && url.hostname !== "localhost") {
    throw new ConfigError([
      { variable: "GOOGLE_REDIRECT_URI", rule: "must use https: unless the host is localhost" },
    ]);
  }
}

export function trustedProxies(config: ControlPlaneConfig): string[] {
  return parseTrustedProxies(config.TRUSTED_PROXY_CIDRS);
}

function parseTrustedProxies(value: string): string[] {
  if (value === "none") {
    return [];
  }
  const entries = value.split(",").map((entry) => entry.trim());
  for (const entry of entries) {
    const rule = trustedProxyProblem(entry);
    if (rule !== undefined) {
      throw new ConfigError([{ variable: "TRUSTED_PROXY_CIDRS", rule }]);
    }
  }
  return entries;
}

function trustedProxyProblem(entry: string): string | undefined {
  const [address = "", prefix, ...rest] = entry.split("/");
  const family = isIP(address);
  if (family === 0 || rest.length > 0) {
    return 'must be "none" or a comma-separated list of IP addresses or CIDRs';
  }
  if (prefix === undefined) {
    return undefined;
  }
  const bits = /^\d+$/.test(prefix) ? Number(prefix) : Number.NaN;
  if (!Number.isInteger(bits) || bits > (family === 4 ? 32 : 128)) {
    return "has a CIDR with an invalid prefix length";
  }
  if (bits === 0) {
    return "must not contain a /0 range";
  }
  return undefined;
}

function checkDashboardOrigin(value: string): void {
  const rule = dashboardOriginRule(value);
  if (rule !== undefined) {
    throw new ConfigError([{ variable: "DASHBOARD_ORIGIN", rule }]);
  }
}
