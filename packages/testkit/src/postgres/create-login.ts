import pg from "pg";
import { newRandomPassword } from "./random-password.ts";
import { validateStartPostgresOptions, type ILoginSpec } from "./start-postgres-options.ts";

const CREATE_ROLE =
  "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L";
const CREATE_ROLE_BYPASS_RLS =
  "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS PASSWORD %L";

export async function createLogin(
  adminUrl: string,
  args: { database: string; login: ILoginSpec },
): Promise<string> {
  const { database, login } = args;
  validateStartPostgresOptions({ database, logins: [login] });
  // Security: pg lets ?user= and ?password= override the URL's credentials (superuser).
  const admin = new URL(adminUrl);
  if (admin.search !== "" || admin.hash !== "") {
    throw new Error("createLogin: adminUrl must not have a query string or fragment");
  }

  const password = newRandomPassword();
  const client = new pg.Client({ connectionString: withDatabase(adminUrl, database) });
  await client.connect();
  try {
    // Security: DDL takes no bind parameters, so Postgres quotes with format(%I, %L).
    const createRole = login.bypassRls === true ? CREATE_ROLE_BYPASS_RLS : CREATE_ROLE;
    await runFormatted(client, createRole, [login.name, password]);
    await runFormatted(client, "GRANT CONNECT ON DATABASE %I TO %I", [database, login.name]);
    if (login.kind === "migrator") {
      await runFormatted(client, "GRANT CREATE ON SCHEMA public TO %I", [login.name]);
    }
  } catch (error) {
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
