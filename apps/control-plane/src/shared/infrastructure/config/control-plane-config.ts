import { isIP, isIPv6 } from "node:net";
import {
  ConfigError,
  field,
  loadConfig,
  type Config,
  type IConfigProblem,
  type Env,
} from "@vetoflux/config";
import { constantTimeEqual } from "@vetoflux/crypto";
import { LOG_LEVELS } from "@vetoflux/logger";
import {
  dashboardOriginRule,
  decodeKey,
  KEY_RULE,
  LOCAL_HOSTS,
  LOCAL_KMS_KEY_ID_PATTERN,
  LOCAL_KMS_KEY_ID_RULE,
} from "./config-checks.ts";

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
  POLICY_ENGINE_ADDRESS: field.string(),
  POLICY_ENGINE_CA_FILE: field.string({ default: "" }),
  POLICY_ENGINE_CERTIFICATE_FILE: field.string({ default: "" }),
  POLICY_ENGINE_PRIVATE_KEY_FILE: field.string({ default: "" }),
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

const POLICY_ENGINE_TLS_VARIABLES = [
  "POLICY_ENGINE_CA_FILE",
  "POLICY_ENGINE_CERTIFICATE_FILE",
  "POLICY_ENGINE_PRIVATE_KEY_FILE",
] as const;

// A DNS name, an IPv4 address or an IPv6 address in brackets, then the port.
const HOST_AND_PORT = /^(?:\[([0-9A-Fa-f:.]+)\]|([A-Za-z0-9.-]+)):([0-9]{1,5})$/;

/** Paths of PEM files. */
export interface IPolicyEngineTlsFiles {
  readonly ca: string;
  readonly certificate: string;
  readonly privateKey: string;
}

export type ControlPlaneConfig = Config<typeof controlPlaneConfigSchema>;

export function loadControlPlaneConfig(env: Env): ControlPlaneConfig {
  const config = loadConfig(controlPlaneConfigSchema, env);
  checkDashboardOrigin(config.DASHBOARD_ORIGIN);
  checkGoogleRedirectUri(config.GOOGLE_REDIRECT_URI);
  parseTrustedProxies(config.TRUSTED_PROXY_CIDRS);
  checkKeys(config);
  checkLocalKmsKeyId(config.LOCAL_KMS_KEY_ID);
  checkPolicyEngine(config);
  return config;
}

/** Null means no TLS, which only a local policy engine may have. */
export function policyEngineTlsFiles(config: ControlPlaneConfig): IPolicyEngineTlsFiles | null {
  if (POLICY_ENGINE_TLS_VARIABLES.every((variable) => config[variable] === "")) {
    return null;
  }
  return {
    ca: config.POLICY_ENGINE_CA_FILE,
    certificate: config.POLICY_ENGINE_CERTIFICATE_FILE,
    privateKey: config.POLICY_ENGINE_PRIVATE_KEY_FILE,
  };
}

export function keyBytes(config: ControlPlaneConfig, variable: KeyVariable): Uint8Array {
  const bytes = decodeKey(config[variable].reveal());
  if (bytes === null) {
    throw new ConfigError([{ variable, rule: KEY_RULE }]);
  }
  return bytes;
}

function checkKeys(config: ControlPlaneConfig): void {
  const problems: IConfigProblem[] = [];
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
  const problems: IConfigProblem[] = [];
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
    throw new ConfigError([{ variable: "LOCAL_KMS_KEY_ID", rule: LOCAL_KMS_KEY_ID_RULE }]);
  }
}

function checkPolicyEngine(config: ControlPlaneConfig): void {
  const host = policyEngineHost(config.POLICY_ENGINE_ADDRESS);
  if (host === null) {
    throw new ConfigError([
      {
        variable: "POLICY_ENGINE_ADDRESS",
        rule: "must be host:port, with an IPv6 host in brackets",
      },
    ]);
  }
  // Security: without TLS, a fake policy engine could approve rules that were never checked.
  if (LOCAL_HOSTS.includes(host) && policyEngineTlsFiles(config) === null) {
    return;
  }
  const missing = POLICY_ENGINE_TLS_VARIABLES.filter((variable) => config[variable] === "");
  if (missing.length > 0) {
    const rule =
      "is required, unless the policy engine's host is localhost, 127.0.0.1 or ::1 and no TLS file is set";
    throw new ConfigError(missing.map((variable) => ({ variable, rule })));
  }
}

function policyEngineHost(address: string): string | null {
  const [, ipv6, name, port] = HOST_AND_PORT.exec(address) ?? [];
  const portNumber = Number(port);
  if (port === undefined || portNumber < 1 || portNumber > 65_535) {
    return null;
  }
  if (ipv6 !== undefined) {
    return isIPv6(ipv6) ? ipv6 : null;
  }
  return name ?? null;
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
