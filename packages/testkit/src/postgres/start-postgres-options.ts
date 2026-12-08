export type LoginKind = "migrator" | "app";

export interface LoginSpec {
  /** Lowercase letters, digits and underscores; not "postgres" and not "pg_…". */
  name: string;
  /** A migrator owns the tables; an app login is the running service and must not. */
  kind: LoginKind;
  /** App logins only. Exists so a test can prove a service refuses such a login. */
  bypassRls?: boolean;
}

export interface StartPostgresOptions {
  /** A database created by docker/postgres/init/01-databases.sql, e.g. "vf_control". */
  database: string;
  logins: readonly LoginSpec[];
  /** Runs once, as `as` (a migrator login), after the logins are created. */
  migrate?: { as: string; run: (databaseUrl: string) => Promise<void> };
  /** Default DEFAULT_STARTUP_TIMEOUT_MS; allowed 10 s to 600 s. */
  startupTimeoutMs?: number;
}

/** Long enough for the first image pull on a slow network. */
export const DEFAULT_STARTUP_TIMEOUT_MS = 120_000;

const MIN_STARTUP_TIMEOUT_MS = 10_000;
const MAX_STARTUP_TIMEOUT_MS = 600_000;

// Postgres identifiers are at most 63 bytes. Security: these names end up in DDL, so only a
// plain lowercase identifier is accepted, before any container starts.
const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

const IDENTIFIER_RULE =
  "must be lowercase letters, digits and underscores, start with a letter, at most 63 characters";

/**
 * Checks the options before Docker is touched. Throws one Error listing every problem.
 * Security: a rejected value is named by its position only, never echoed, since it may be an
 * injection attempt that would otherwise reach logs.
 */
export function validateStartPostgresOptions(options: StartPostgresOptions): void {
  const problems: string[] = [];

  if (!IDENTIFIER.test(options.database)) {
    problems.push(`database: ${IDENTIFIER_RULE}`);
  }

  const seen = new Set<string>();
  options.logins.forEach((login, index) => {
    const where = `logins[${String(index)}]`;
    if (!IDENTIFIER.test(login.name)) {
      problems.push(`${where}.name: ${IDENTIFIER_RULE}`);
      return;
    }
    if (login.name === "postgres" || login.name.startsWith("pg_")) {
      problems.push(`${where}.name: "postgres" and names starting with "pg_" are reserved`);
    }
    if (seen.has(login.name)) {
      problems.push(`${where}.name: duplicate login name "${login.name}"`);
    }
    seen.add(login.name);
    if (login.bypassRls === true && login.kind !== "app") {
      problems.push(`${where} (${login.name}): bypassRls is only allowed on app logins`);
    }
  });

  if (options.migrate !== undefined) {
    const target = options.logins.find((login) => login.name === options.migrate?.as);
    // Security: migrations run as an app login would make it the table owner, and owners
    // bypass row-level security.
    if (target?.kind !== "migrator") {
      problems.push("migrate.as: must name a declared login of kind migrator");
    }
  }

  const timeout = options.startupTimeoutMs;
  if (
    timeout !== undefined &&
    !(
      Number.isInteger(timeout) &&
      timeout >= MIN_STARTUP_TIMEOUT_MS &&
      timeout <= MAX_STARTUP_TIMEOUT_MS
    )
  ) {
    problems.push(
      `startupTimeoutMs: must be an integer from ${String(MIN_STARTUP_TIMEOUT_MS)} to ${String(MAX_STARTUP_TIMEOUT_MS)}`,
    );
  }

  if (problems.length > 0) {
    throw new Error(`Invalid startPostgres options:\n${problems.join("\n")}`);
  }
}
