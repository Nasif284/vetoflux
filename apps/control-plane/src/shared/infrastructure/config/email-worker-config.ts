import {
  ConfigError,
  field,
  loadConfig,
  type Config,
  type ConfigProblem,
  type Env,
  type Secret,
} from "@vetoflux/config";
import { LOG_LEVELS } from "@vetoflux/logger";
import { dashboardOriginRule, decodeKey, KEY_RULE } from "./config-checks.ts";

// Security: only what the worker needs. None of the API's other secrets (sign-in keys, Google,
// the s4_app URL), so a leak from the worker exposes less (spec Q17).
export const emailWorkerConfigSchema = {
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  // The s4_system login: it reads and updates email_outbox only.
  EMAIL_WORKER_DATABASE_URL: field.secret(),
  EMAIL_PAYLOAD_KEY: field.secret(),
  DASHBOARD_ORIGIN: field.url({ protocols: ["https:", "http:"] }),
  EMAIL_FROM: field.string(),
  EMAIL_FROM_NAME: field.string({ default: "Vetoflux" }),
  SMTP_HOST: field.string(),
  SMTP_PORT: field.int({ min: 1, max: 65_535, default: 587 }),
  SMTP_REQUIRE_TLS: field.bool({ default: true }),
  SMTP_USER: field.string({ default: "" }),
  EMAIL_POLL_INTERVAL_MS: field.int({ min: 100, max: 60_000, default: 2_000 }),
  EMAIL_BATCH_SIZE: field.int({ min: 1, max: 100, default: 10 }),
  SHUTDOWN_GRACE_MS: field.int({ min: 1_000, max: 120_000, default: 25_000 }),
};

export type EmailWorkerConfig = Config<typeof emailWorkerConfigSchema> & {
  /** Set only when SMTP_USER is; null means the SMTP server takes no login. */
  readonly SMTP_PASSWORD: Secret | null;
};

const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "::1"];

// One "@", something on each side, and no whitespace (CR and LF included).
const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+$/;

/**
 * Loads and checks the email worker's config. Throws one ConfigError listing every problem
 * (variable names and rules only, never values), so the worker does not start.
 */
export function loadEmailWorkerConfig(env: Env): EmailWorkerConfig {
  const problems: ConfigProblem[] = [];
  let config: Config<typeof emailWorkerConfigSchema> | null = null;
  try {
    config = loadConfig(emailWorkerConfigSchema, env);
  } catch (error) {
    problems.push(...problemsOf(error));
  }
  problems.push(...rawValueProblems(env));

  let password: Secret | null = null;
  if (present(env.SMTP_USER)) {
    try {
      password = loadConfig({ SMTP_PASSWORD: field.secret() }, env).SMTP_PASSWORD;
    } catch (error) {
      problems.push(...problemsOf(error));
    }
  }

  if (problems.length > 0 || config === null) {
    throw new ConfigError(problems);
  }
  return Object.freeze({ ...config, SMTP_PASSWORD: password });
}

/** The 32 bytes of EMAIL_PAYLOAD_KEY; loadEmailWorkerConfig already checked it. */
export function emailPayloadKeyBytes(config: EmailWorkerConfig): Uint8Array {
  const bytes = decodeKey(config.EMAIL_PAYLOAD_KEY.reveal());
  if (bytes === null) {
    throw new ConfigError([{ variable: "EMAIL_PAYLOAD_KEY", rule: KEY_RULE }]);
  }
  return bytes;
}

// Rules the schema cannot express. Each one skips a missing value, which the schema reports.
function rawValueProblems(env: Env): ConfigProblem[] {
  const problems: ConfigProblem[] = [];
  const key = env.EMAIL_PAYLOAD_KEY;
  if (present(key) && decodeKey(key) === null) {
    problems.push({ variable: "EMAIL_PAYLOAD_KEY", rule: KEY_RULE });
  }
  const origin = env.DASHBOARD_ORIGIN;
  if (present(origin) && URL.canParse(origin)) {
    const rule = dashboardOriginRule(origin);
    if (rule !== undefined) {
      problems.push({ variable: "DASHBOARD_ORIGIN", rule });
    }
  }
  const from = env.EMAIL_FROM;
  if (present(from) && !EMAIL_ADDRESS.test(from)) {
    problems.push({ variable: "EMAIL_FROM", rule: "must be one email address, with no spaces" });
  }
  // Security: a line break in a header value would let it add headers (Bcc) to every email.
  const fromName = env.EMAIL_FROM_NAME;
  if (present(fromName) && /[\r\n]/.test(fromName)) {
    problems.push({ variable: "EMAIL_FROM_NAME", rule: "must not contain line breaks" });
  }
  // Security: without TLS the one-time links in every email cross the network in clear text.
  const host = env.SMTP_HOST;
  if (env.SMTP_REQUIRE_TLS === "false" && present(host) && !LOCAL_HOSTS.includes(host)) {
    problems.push({
      variable: "SMTP_REQUIRE_TLS",
      rule: "may be false only when SMTP_HOST is localhost, 127.0.0.1 or ::1",
    });
  }
  return problems;
}

function present(value: string | undefined): value is string {
  return value !== undefined && value !== "";
}

function problemsOf(error: unknown): readonly ConfigProblem[] {
  if (error instanceof ConfigError) {
    return error.problems;
  }
  throw error;
}
