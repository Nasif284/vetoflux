import {
  ConfigError,
  field,
  loadConfig,
  type ConfigProblem,
  type Env,
  type Secret,
} from "@vetoflux/config";
import { isIP } from "node:net";
import { LOG_LEVELS, type LogLevel } from "@vetoflux/logger";

/** S4's settings, checked once at start-up (spec §4.9). */
export interface S4Config {
  readonly port: number;
  /** 127.0.0.1 by default: reachable only from this machine. A container sets 0.0.0.0. */
  readonly host: string;
  readonly logLevel: LogLevel;
  /** The s4_app login (no BYPASSRLS). Holds a password, so it stays a Secret until used. */
  readonly databaseUrl: Secret;
  /** A bare origin such as http://localhost:5173: the only CORS and Origin-check value. */
  readonly dashboardOrigin: string;
  /** The `iss` of every access token. */
  readonly apiPublicUrl: string;
  /**
   * Proxy addresses and CIDR ranges whose X-Forwarded-For is believed (spec Q22, changed
   * 4 Dec 2026: Fastify refuses hop counts). Empty locally; the ALB subnets in production.
   */
  readonly trustedProxies: readonly string[];
  readonly jwtSigningKey: Uint8Array;
  readonly emailPayloadKey: Uint8Array;
}

/**
 * Extra log redaction for S4, on top of the logger's built-in paths (spec §4.9). The OAuth
 * names are for Part B; listing them now costs nothing.
 */
export const S4_REDACT_PATHS: readonly string[] = Object.freeze([
  'res.headers["set-cookie"]',
  "access_token",
  "refresh_token",
  "id_token",
  "code",
  "code_verifier",
  "state",
  "nonce",
  "email",
  "*.email",
  "display_name",
]);

const SCHEMA = {
  PORT: field.int({ min: 1, max: 65535, default: 3000 }),
  HOST: field.string({ default: "127.0.0.1" }),
  LOG_LEVEL: field.enum({ values: LOG_LEVELS, default: "info" }),
  S4_DATABASE_URL: field.secret(),
  DASHBOARD_ORIGIN: field.url({ protocols: ["http:", "https:"] }),
  API_PUBLIC_URL: field.url({ protocols: ["http:", "https:"] }),
  TRUST_PROXY: field.string({ default: "" }),
  JWT_SIGNING_KEY: field.secret(),
  EMAIL_PAYLOAD_KEY: field.secret(),
} as const;

// HS256 needs a key at least as long as its 32-byte output (RFC 7518 §3.2); AES-256 exactly 32.
const MIN_JWT_KEY_BYTES = 32;
const EMAIL_KEY_BYTES = 32;

/**
 * Loads and checks S4's settings. Fails closed: every problem is collected and one ConfigError
 * is thrown, so S4 exits before it listens (spec §10). Messages name the variable and the rule,
 * never the value, which may be a secret.
 */
export function loadS4Config(env: Env): S4Config {
  const problems: ConfigProblem[] = [];

  let base: ReturnType<typeof loadConfig<typeof SCHEMA>> | undefined;
  try {
    base = loadConfig(SCHEMA, env);
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error;
    }
    problems.push(...error.problems);
  }

  // The checks below need more than the field kinds give. They read the raw values directly, so
  // their problems are reported together with the ones above.
  const databaseProblem = checkDatabaseUrl(env["S4_DATABASE_URL"]);
  const originProblem = checkBareOrigin(env["DASHBOARD_ORIGIN"]);
  const proxies = parseTrustedProxies(env["TRUST_PROXY"]);
  const jwtKey = decodeKey(
    env["JWT_SIGNING_KEY"],
    (bytes) => bytes >= MIN_JWT_KEY_BYTES,
    `at least ${String(MIN_JWT_KEY_BYTES)}`,
  );
  const emailKey = decodeKey(
    env["EMAIL_PAYLOAD_KEY"],
    (bytes) => bytes === EMAIL_KEY_BYTES,
    `exactly ${String(EMAIL_KEY_BYTES)}`,
  );

  addProblem(problems, "S4_DATABASE_URL", databaseProblem);
  addProblem(problems, "DASHBOARD_ORIGIN", originProblem);
  addProblem(problems, "TRUST_PROXY", proxies.problem);
  addProblem(problems, "JWT_SIGNING_KEY", jwtKey.problem);
  addProblem(problems, "EMAIL_PAYLOAD_KEY", emailKey.problem);

  if (
    problems.length > 0 ||
    base === undefined ||
    jwtKey.bytes === null ||
    emailKey.bytes === null
  ) {
    throw new ConfigError(problems);
  }

  return Object.freeze({
    port: base.PORT,
    host: base.HOST,
    logLevel: base.LOG_LEVEL,
    databaseUrl: base.S4_DATABASE_URL,
    dashboardOrigin: new URL(base.DASHBOARD_ORIGIN).origin,
    apiPublicUrl: base.API_PUBLIC_URL,
    trustedProxies: Object.freeze(proxies.list),
    jwtSigningKey: jwtKey.bytes,
    emailPayloadKey: emailKey.bytes,
  });
}

function addProblem(problems: ConfigProblem[], variable: string, rule: string | null): void {
  // A variable already reported (missing, or failing its field rule) is not reported twice.
  if (rule !== null && !problems.some((problem) => problem.variable === variable)) {
    problems.push({ variable, rule });
  }
}

function checkDatabaseUrl(raw: string | undefined): string | null {
  if (raw === undefined || raw === "") {
    return null; // reported as "is required" by the schema
  }
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (url === null || (url.protocol !== "postgresql:" && url.protocol !== "postgres:")) {
    return "must be a postgresql:// URL";
  }
  return null;
}

/** The Origin header is compared as an exact string, so the setting must be a bare origin. */
function checkBareOrigin(raw: string | undefined): string | null {
  if (raw === undefined || raw === "" || !URL.canParse(raw)) {
    return null; // reported by the schema
  }
  const url = new URL(raw);
  if (
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    return "must be an origin only (scheme, host, port), with no path, query or credentials";
  }
  return null;
}

// Standard base64 with padding, as `openssl rand -base64 32` prints it. Node's decoder skips
// characters it does not know, so the text is checked first: a typo must fail, not shorten the key.
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function decodeKey(
  raw: string | undefined,
  sizeIsRight: (bytes: number) => boolean,
  sizeRule: string,
): { bytes: Uint8Array | null; problem: string | null } {
  if (raw === undefined || raw === "") {
    return { bytes: null, problem: null }; // reported as "is required" by the schema
  }
  if (!BASE64.test(raw)) {
    return { bytes: null, problem: "must be base64 (generate with: openssl rand -base64 32)" };
  }
  const bytes = new Uint8Array(Buffer.from(raw, "base64"));
  if (!sizeIsRight(bytes.length)) {
    return { bytes: null, problem: `must decode to ${sizeRule} bytes` };
  }
  return { bytes, problem: null };
}

/**
 * A comma-separated list of IP addresses and CIDR ranges. Only those: Fastify also accepts
 * names such as "loopback", but an exact list is easier to review.
 */
function parseTrustedProxies(raw: string | undefined): { list: string[]; problem: string | null } {
  if (raw === undefined || raw.trim() === "") {
    return { list: [], problem: null }; // trust nobody: X-Forwarded-For is ignored
  }
  const list = raw.split(",").map((entry) => entry.trim());
  if (!list.every(isAddressOrRange)) {
    return { list: [], problem: "must be a comma-separated list of IP addresses or CIDR ranges" };
  }
  return { list, problem: null };
}

function isAddressOrRange(entry: string): boolean {
  const [address = "", prefix, extra] = entry.split("/");
  const version = isIP(address);
  if (version === 0 || extra !== undefined) {
    return false;
  }
  if (prefix === undefined) {
    return true;
  }
  const bits = version === 4 ? 32 : 128;
  return /^\d{1,3}$/.test(prefix) && Number(prefix) <= bits;
}
