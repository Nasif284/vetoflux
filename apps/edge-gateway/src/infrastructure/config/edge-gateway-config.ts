import {
  ConfigError,
  field,
  loadConfig,
  type Config,
  type Env,
  type IConfigProblem,
} from "@vetoflux/config";
import { constantTimeEqual } from "@vetoflux/crypto";
import { LOG_LEVELS } from "@vetoflux/logger";

const KEY_BYTES = 32;
const KEY_RULE = "must be standard base64 of exactly 32 bytes";
const KEY_ID_PATTERN = /^local-[a-z0-9-]{1,32}$/;
const KEY_ID_RULE = "must match ^local-[a-z0-9-]{1,32}$";
const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "::1"];

export const edgeGatewayConfigSchema = {
  HOST: field.string(),
  PORT: field.int({ min: 1, max: 65_535 }),
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  SHUTDOWN_GRACE_MS: field.int({ min: 1_000, max: 120_000, default: 30_000 }),
  REDIS_URL: field.url({ protocols: ["rediss:", "redis:"] }),
  REDIS_USERNAME: field.string(),
  REDIS_PASSWORD: field.secret(),
  AGENT_KEY_HASH_KEY: field.secret(),
  GATEWAY_LOCAL_KMS_KEY: field.secret(),
  GATEWAY_LOCAL_KMS_KEY_ID: field.string(),
};

export type EdgeGatewayConfig = Config<typeof edgeGatewayConfigSchema>;

export type GatewayKeyVariable = "AGENT_KEY_HASH_KEY" | "GATEWAY_LOCAL_KMS_KEY";

export function loadEdgeGatewayConfig(env: Env): EdgeGatewayConfig {
  const config = loadConfig(edgeGatewayConfigSchema, env);
  const problems = [
    ...redisUrlProblems(config.REDIS_URL),
    ...keyProblems(config),
    ...keyIdProblems(config.GATEWAY_LOCAL_KMS_KEY_ID),
  ];
  if (problems.length > 0) {
    throw new ConfigError(problems);
  }
  return config;
}

export function gatewayKeyBytes(
  config: EdgeGatewayConfig,
  variable: GatewayKeyVariable,
): Uint8Array {
  const bytes = decodeKey(config[variable].reveal());
  if (bytes === null) {
    throw new ConfigError([{ variable, rule: KEY_RULE }]);
  }
  return bytes;
}

function redisUrlProblems(value: string): IConfigProblem[] {
  const url = new URL(value);
  // URL keeps the brackets around an IPv6 host.
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  if (host === "") {
    return [{ variable: "REDIS_URL", rule: "must name a host" }];
  }
  // Security: without TLS, anyone on the network could read the password and swap a bundle.
  if (url.protocol === "redis:" && !LOCAL_HOSTS.includes(host)) {
    return [
      {
        variable: "REDIS_URL",
        rule: "must use rediss: unless the host is localhost, 127.0.0.1 or ::1",
      },
    ];
  }
  return [];
}

function keyProblems(config: EdgeGatewayConfig): IConfigProblem[] {
  const hashKey = decodeKey(config.AGENT_KEY_HASH_KEY.reveal());
  const gatewayKey = decodeKey(config.GATEWAY_LOCAL_KMS_KEY.reveal());
  const problems: IConfigProblem[] = [];
  if (hashKey === null) {
    problems.push({ variable: "AGENT_KEY_HASH_KEY", rule: KEY_RULE });
  }
  if (gatewayKey === null) {
    problems.push({ variable: "GATEWAY_LOCAL_KMS_KEY", rule: KEY_RULE });
  }
  // Security: one key, one purpose, so a leak of the hash key does not open the credentials too.
  if (hashKey !== null && gatewayKey !== null && constantTimeEqual(hashKey, gatewayKey)) {
    problems.push(
      { variable: "AGENT_KEY_HASH_KEY", rule: "must differ from GATEWAY_LOCAL_KMS_KEY" },
      { variable: "GATEWAY_LOCAL_KMS_KEY", rule: "must differ from AGENT_KEY_HASH_KEY" },
    );
  }
  return problems;
}

function keyIdProblems(value: string): IConfigProblem[] {
  return KEY_ID_PATTERN.test(value)
    ? []
    : [{ variable: "GATEWAY_LOCAL_KMS_KEY_ID", rule: KEY_ID_RULE }];
}

function decodeKey(raw: string): Uint8Array | null {
  const bytes = Buffer.from(raw, "base64");
  // Node skips characters that are not base64, so only an exact round trip proves the format.
  if (bytes.length !== KEY_BYTES || bytes.toString("base64") !== raw) {
    return null;
  }
  return new Uint8Array(bytes);
}
