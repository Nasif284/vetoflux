import pg from "pg";
import { newRandomPassword } from "./random-password.ts";
import { validateStartPostgresOptions, type LoginSpec } from "./start-postgres-options.ts";

const CREATE_ROLE =
  "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L";
// Test-only: lets a test prove that a service refuses a login that skips row-level security.
const CREATE_ROLE_BYPASS_RLS =
  "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS PASSWORD %L";

/**
 * Creates one login with the fixed rights of its kind and returns its URL to `database`.
 * These rights are what every RLS test relies on (spec testkit-postgres §4.4); the local init
 * script and Terraform must grant the same.
 *
 * `adminUrl` is a superuser URL to any database on the server.
 */
export async function createLogin(
  adminUrl: string,
  args: { database: string; login: LoginSpec },
): Promise<string> {
  const { database, login } = args;
  // Same name checks as startPostgres: a second guard besides format() quoting below.
  validateStartPostgresOptions({ database, logins: [login] });
  // Security: pg reads ?user= and ?password= over the URL's own credentials, so a query string
  // kept in the returned URL could make an "app" URL connect as the superuser.
  const admin = new URL(adminUrl);
  if (admin.search !== "" || admin.hash !== "") {
    throw new Error("createLogin: adminUrl must not have a query string or fragment");
  }

  const password = newRandomPassword();
  // GRANT CREATE ON SCHEMA applies to the schema of the database we are connected to.
  const client = new pg.Client({ connectionString: withDatabase(adminUrl, database) });
  await client.connect();
  try {
    // Security: DDL takes no bind parameters, so Postgres quotes the values itself with
    // format(%I identifier, %L literal); TS never joins SQL strings. Every login is NOSUPERUSER,
    // and only an explicit bypassRls (for negative tests) changes NOBYPASSRLS.
    // CREATE ROLE fails on an existing name, so a test cannot reset another test's login.
    const createRole = login.bypassRls === true ? CREATE_ROLE_BYPASS_RLS : CREATE_ROLE;
    await runFormatted(client, createRole, [login.name, password]);
    await runFormatted(client, "GRANT CONNECT ON DATABASE %I TO %I", [database, login.name]);
    if (login.kind === "migrator") {
      // Lets the migrator create, and so own, the tables. The app login never owns them,
      // because owners bypass row-level security.
      await runFormatted(client, "GRANT CREATE ON SCHEMA public TO %I", [login.name]);
    }
  } catch (error) {
    // Security: name the login, never the password, also in the kept `cause`, in case a driver
    // message ever quotes the statement.
    if (error instanceof Error) {
      error.message = error.message.replaceAll(password, "[redacted]");
      error.stack = error.stack?.replaceAll(password, "[redacted]");
    }
    const reason = error instanceof Error ? error.message : "unknown error";
    throw new Error(`createLogin: could not create login ${login.name}: ${reason}`, {
      cause: error,
    });
  } finally {
    await client.end();
  }

  return withCredentials(withDatabase(adminUrl, database), login.name, password);
}

async function runFormatted(client: pg.Client, template: string, values: string[]): Promise<void> {
  // Only the $n placeholders are generated; the template and values travel as bound parameters.
  const placeholders = values.map((_, index) => `$${String(index + 2)}::text`).join(", ");
  const result = await client.query<{ sql: string }>(
    `SELECT format($1::text, ${placeholders}) AS sql`,
    [template, ...values],
  );
  const sql = result.rows[0]?.sql;
  if (sql === undefined) {
    throw new Error("format() returned no row");
  }
  await client.query(sql);
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${encodeURIComponent(database)}`;
  return parsed.toString();
}

function withCredentials(url: string, user: string, password: string): string {
  const parsed = new URL(url);
  parsed.username = encodeURIComponent(user);
  parsed.password = encodeURIComponent(password);
  return parsed.toString();
}
