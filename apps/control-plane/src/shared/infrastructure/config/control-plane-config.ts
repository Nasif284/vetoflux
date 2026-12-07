import { ConfigError, field, loadConfig, type Config, type Env } from "@vetoflux/config";
import { LOG_LEVELS } from "@vetoflux/logger";

export const controlPlaneConfigSchema = {
  HOST: field.string(),
  PORT: field.int({ min: 1, max: 65_535 }),
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  DATABASE_URL: field.secret(),
  DASHBOARD_ORIGIN: field.url({ protocols: ["https:", "http:"] }),
  // Security: a hop count, never "trust all", so a client cannot fake X-Forwarded-For.
  TRUST_PROXY_HOPS: field.int({ min: 0, max: 5 }),
  BODY_LIMIT_BYTES: field.int({ min: 1_024, max: 4_194_304, default: 65_536 }),
  REQUEST_TIMEOUT_MS: field.int({ min: 1_000, max: 120_000, default: 30_000 }),
  // Longer than the ALB idle timeout (60 s), so the ALB never reuses a socket Node has closed.
  KEEP_ALIVE_TIMEOUT_MS: field.int({ min: 1_000, max: 300_000, default: 65_000 }),
  SHUTDOWN_GRACE_MS: field.int({ min: 1_000, max: 120_000, default: 25_000 }),
  READINESS_TIMEOUT_MS: field.int({ min: 100, max: 5_000, default: 1_000 }),
};

export type ControlPlaneConfig = Config<typeof controlPlaneConfigSchema>;

/**
 * Loads and checks the S4 config. Throws a ConfigError (variable names and rules only, never
 * values) when anything is missing or invalid, so the service does not start.
 */
export function loadControlPlaneConfig(env: Env): ControlPlaneConfig {
  const config = loadConfig(controlPlaneConfigSchema, env);
  checkDashboardOrigin(config.DASHBOARD_ORIGIN);
  return config;
}

function checkDashboardOrigin(value: string): void {
  const url = new URL(value);
  // Security: CORS with credentials compares origins as exact strings, so only a bare origin
  // can ever match; plain http is allowed only for local development.
  if (url.origin !== value) {
    throw new ConfigError([
      { variable: "DASHBOARD_ORIGIN", rule: "must be an origin only (no path, query or slash)" },
    ]);
  }
  if (url.protocol === "http:" && url.hostname !== "localhost") {
    throw new ConfigError([
      { variable: "DASHBOARD_ORIGIN", rule: "must use https: unless the host is localhost" },
    ]);
  }
}
