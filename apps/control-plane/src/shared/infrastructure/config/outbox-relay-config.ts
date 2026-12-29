import { isIPv6 } from "node:net";
import {
  ConfigError,
  field,
  loadConfig,
  Secret,
  type Config,
  type Env,
  type IConfigProblem,
} from "@vetoflux/config";
import { LOG_LEVELS } from "@vetoflux/logger";
import { LOCAL_HOSTS } from "./config-checks.ts";

export const KafkaSecurityModes = Object.freeze({
  PLAINTEXT: "plaintext",
  SASL_SSL: "sasl_ssl",
});

export const outboxRelayConfigSchema = {
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  OUTBOX_RELAY_DATABASE_URL: field.secret(),
  KAFKA_BROKERS: field.string(),
  KAFKA_SECURITY: field.enum({
    values: [KafkaSecurityModes.PLAINTEXT, KafkaSecurityModes.SASL_SSL],
    default: KafkaSecurityModes.SASL_SSL,
  }),
  KAFKA_DELIVERY_TIMEOUT_MS: field.int({ min: 1_000, max: 10_000, default: 5_000 }),
  OUTBOX_RELAY_POLL_INTERVAL_MS: field.int({ min: 100, max: 10_000, default: 500 }),
  BUILD_VERSION: field.string({ default: "dev" }),
  SHUTDOWN_GRACE_MS: field.int({ min: 1_000, max: 120_000, default: 25_000 }),
};

export type OutboxRelayConfig = Config<typeof outboxRelayConfigSchema> & {
  readonly KAFKA_SASL_USERNAME: Secret | null;
  readonly KAFKA_SASL_PASSWORD: Secret | null;
};

export interface IKafkaBroker {
  readonly host: string;
  readonly port: number;
}

const SASL_VARIABLES = ["KAFKA_SASL_USERNAME", "KAFKA_SASL_PASSWORD"] as const;
const MAX_BROKERS = 10;
const MAX_PORT = 65_535;
const BROKERS_RULE = "must be 1 to 10 host:port entries, comma separated, without spaces";
const BROKER = /^(?:\[([0-9a-fA-F:.]+)\]|([A-Za-z0-9._-]+)):(\d{1,5})$/;

export function loadOutboxRelayConfig(env: Env): OutboxRelayConfig {
  const problems: IConfigProblem[] = [];
  let config: Config<typeof outboxRelayConfigSchema> | null = null;
  try {
    config = loadConfig(outboxRelayConfigSchema, env);
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error;
    }
    problems.push(...error.problems);
  }
  // The raw values are checked too, so one start reports every problem.
  problems.push(...brokerProblems(env), ...saslProblems(env));

  if (problems.length > 0 || config === null) {
    throw new ConfigError(problems);
  }
  return Object.freeze({
    ...config,
    KAFKA_SASL_USERNAME: optionalSecret(env.KAFKA_SASL_USERNAME),
    KAFKA_SASL_PASSWORD: optionalSecret(env.KAFKA_SASL_PASSWORD),
  });
}

export function kafkaBrokers(config: OutboxRelayConfig): readonly IKafkaBroker[] {
  const brokers = parseBrokers(config.KAFKA_BROKERS);
  if (brokers === null) {
    throw new ConfigError([{ variable: "KAFKA_BROKERS", rule: BROKERS_RULE }]);
  }
  return brokers;
}

function brokerProblems(env: Env): IConfigProblem[] {
  const raw = env.KAFKA_BROKERS;
  if (!present(raw)) {
    return [];
  }
  const brokers = parseBrokers(raw);
  if (brokers === null) {
    return [{ variable: "KAFKA_BROKERS", rule: BROKERS_RULE }];
  }
  // Security: without TLS the events of every workspace would cross the network readable.
  if (
    env.KAFKA_SECURITY === KafkaSecurityModes.PLAINTEXT &&
    !brokers.every(({ host }) => LOCAL_HOSTS.includes(host))
  ) {
    return [
      {
        variable: "KAFKA_SECURITY",
        rule: "may be plaintext only when every broker is localhost, 127.0.0.1 or ::1",
      },
    ];
  }
  return [];
}

function saslProblems(env: Env): IConfigProblem[] {
  const security = present(env.KAFKA_SECURITY) ? env.KAFKA_SECURITY : KafkaSecurityModes.SASL_SSL;
  if (security === KafkaSecurityModes.SASL_SSL) {
    return SASL_VARIABLES.filter((variable) => !present(env[variable])).map((variable) => ({
      variable,
      rule: "is required when KAFKA_SECURITY is sasl_ssl",
    }));
  }
  if (security === KafkaSecurityModes.PLAINTEXT) {
    // Security: a login next to plaintext means someone expects protection that is not there.
    return SASL_VARIABLES.filter((variable) => present(env[variable])).map((variable) => ({
      variable,
      rule: "must be empty when KAFKA_SECURITY is plaintext",
    }));
  }
  return [];
}

function parseBrokers(raw: string): IKafkaBroker[] | null {
  const entries = raw.split(",");
  if (entries.length > MAX_BROKERS) {
    return null;
  }
  const brokers: IKafkaBroker[] = [];
  for (const entry of entries) {
    const broker = parseBroker(entry);
    if (broker === null) {
      return null;
    }
    brokers.push(broker);
  }
  return brokers;
}

function parseBroker(entry: string): IKafkaBroker | null {
  const match = BROKER.exec(entry);
  if (match === null) {
    return null;
  }
  const [, ipv6, name] = match;
  const host = ipv6 ?? name;
  const port = Number(match[3]);
  if (host === undefined || port < 1 || port > MAX_PORT) {
    return null;
  }
  if (ipv6 !== undefined && !isIPv6(ipv6)) {
    return null;
  }
  return { host, port };
}

function optionalSecret(value: string | undefined): Secret | null {
  return present(value) ? new Secret(value) : null;
}

function present(value: string | undefined): value is string {
  return value !== undefined && value !== "";
}
