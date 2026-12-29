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
  decodeKey,
  KEY_RULE,
  LOCAL_HOSTS,
  LOCAL_KMS_KEY_ID_PATTERN,
  LOCAL_KMS_KEY_ID_RULE,
} from "./config-checks.ts";

export const configPublisherConfigSchema = {
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  CONFIG_PUBLISHER_DATABASE_URL: field.secret(),
  REDIS_URL: field.url({ protocols: ["rediss:", "redis:"] }),
  REDIS_USERNAME: field.string(),
  REDIS_PASSWORD: field.secret(),
  REDIS_COMMAND_TIMEOUT_MS: field.int({ min: 100, max: 10_000, default: 2_000 }),
  LOCAL_KMS_KEY: field.secret(),
  LOCAL_KMS_KEY_ID: field.string(),
  GATEWAY_LOCAL_KMS_KEY: field.secret(),
  GATEWAY_LOCAL_KMS_KEY_ID: field.string(),
  CONFIG_PUBLISH_POLL_INTERVAL_MS: field.int({ min: 100, max: 10_000, default: 500 }),
  CONFIG_RECONCILE_INTERVAL_MS: field.int({ min: 10_000, max: 600_000, default: 60_000 }),
  SHUTDOWN_GRACE_MS: field.int({ min: 1_000, max: 120_000, default: 25_000 }),
};

export type ConfigPublisherConfig = Config<typeof configPublisherConfigSchema>;

export type PublisherKeyVariable = "LOCAL_KMS_KEY" | "GATEWAY_LOCAL_KMS_KEY";

export function loadConfigPublisherConfig(env: Env): ConfigPublisherConfig {
  const config = loadConfig(configPublisherConfigSchema, env);
  const problems = [
    ...redisUrlProblems(config.REDIS_URL),
    ...keyProblems(config),
    ...keyIdProblems(config),
  ];
  if (problems.length > 0) {
    throw new ConfigError(problems);
  }
  return config;
}

export function publisherKeyBytes(
  config: ConfigPublisherConfig,
  variable: PublisherKeyVariable,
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
  // Security: without TLS the password and the config bundles would cross the network readable.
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

function keyProblems(config: ConfigPublisherConfig): IConfigProblem[] {
  const credentialKey = decodeKey(config.LOCAL_KMS_KEY.reveal());
  const gatewayKey = decodeKey(config.GATEWAY_LOCAL_KMS_KEY.reveal());
  const problems: IConfigProblem[] = [];
  if (credentialKey === null) {
    problems.push({ variable: "LOCAL_KMS_KEY", rule: KEY_RULE });
  }
  if (gatewayKey === null) {
    problems.push({ variable: "GATEWAY_LOCAL_KMS_KEY", rule: KEY_RULE });
  }
  // Security: a shared key would let the gateway open every stored credential, not only bundles.
  if (
    credentialKey !== null &&
    gatewayKey !== null &&
    constantTimeEqual(credentialKey, gatewayKey)
  ) {
    problems.push(
      { variable: "LOCAL_KMS_KEY", rule: "must differ from GATEWAY_LOCAL_KMS_KEY" },
      { variable: "GATEWAY_LOCAL_KMS_KEY", rule: "must differ from LOCAL_KMS_KEY" },
    );
  }
  return problems;
}

function keyIdProblems(config: ConfigPublisherConfig): IConfigProblem[] {
  // Security: the id says which key wrapped a value, so two keys must never share one.
  if (config.LOCAL_KMS_KEY_ID === config.GATEWAY_LOCAL_KMS_KEY_ID) {
    return [
      { variable: "LOCAL_KMS_KEY_ID", rule: "must differ from GATEWAY_LOCAL_KMS_KEY_ID" },
      { variable: "GATEWAY_LOCAL_KMS_KEY_ID", rule: "must differ from LOCAL_KMS_KEY_ID" },
    ];
  }
  return (["LOCAL_KMS_KEY_ID", "GATEWAY_LOCAL_KMS_KEY_ID"] as const)
    .filter((variable) => !LOCAL_KMS_KEY_ID_PATTERN.test(config[variable]))
    .map((variable) => ({ variable, rule: LOCAL_KMS_KEY_ID_RULE }));
}
