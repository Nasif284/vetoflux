import { isIP } from "node:net";
import { ConfigError, field, loadConfig, type Config, type Env } from "@vetoflux/config";
import { LOG_LEVELS } from "@vetoflux/logger";

export const controlPlaneConfigSchema = {
  HOST: field.string(),
  PORT: field.int({ min: 1, max: 65_535 }),
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  DATABASE_URL: field.secret(),
  DASHBOARD_ORIGIN: field.url({ protocols: ["https:", "http:"] }),
  // Security: the load balancer's addresses, never "trust all", so a client that reaches the
  // pod directly cannot fake X-Forwarded-For. "none" trusts no proxy (local).
  TRUSTED_PROXY_CIDRS: field.string(),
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
  parseTrustedProxies(config.TRUSTED_PROXY_CIDRS);
  return config;
}

/** The proxy addresses and CIDRs to trust for X-Forwarded-*; empty when the setting is "none". */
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
  // Security: a /0 range would trust every peer, which is what this setting exists to prevent.
  if (bits === 0) {
    return "must not contain a /0 range";
  }
  return undefined;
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
