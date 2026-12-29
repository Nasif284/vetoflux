export type LoginKind = "migrator" | "app";

export interface ILoginSpec {
  name: string;
  kind: LoginKind;
  bypassRls?: boolean;
}

export interface IStartPostgresOptions {
  database: string;
  logins: readonly ILoginSpec[];
  migrate?: { as: string; run: (databaseUrl: string) => Promise<void> };
  startupTimeoutMs?: number;
}

export const DEFAULT_STARTUP_TIMEOUT_MS = 120_000;

const MIN_STARTUP_TIMEOUT_MS = 10_000;
const MAX_STARTUP_TIMEOUT_MS = 600_000;

// Security: these names go into DDL, so only a plain lowercase identifier (max 63 bytes).
const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

const IDENTIFIER_RULE =
  "must be lowercase letters, digits and underscores, start with a letter, at most 63 characters";

export function validateStartPostgresOptions(options: IStartPostgresOptions): void {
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
    // Security: the migrator must own the tables, because owners bypass row-level security.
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
