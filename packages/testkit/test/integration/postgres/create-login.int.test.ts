import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLogin } from "../../../src/postgres/create-login.ts";
import { startPostgres } from "../../../src/postgres/start-postgres.ts";
import type { StartedPostgres } from "../../../src/postgres/start-postgres.ts";

/** Runs one query on a fresh connection and always closes it. */
async function query(connectionString: string, sql: string): Promise<Record<string, unknown>[]> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query<Record<string, unknown>>(sql);
    return result.rows;
  } finally {
    await client.end();
  }
}

/** Narrows a query cell to a string, so a wrong type fails the test instead of passing silently. */
function textOf(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("expected a string value");
  }
  return value;
}

function errorCodeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
}

/** The same URL pointed at another database on the same server. */
function withDatabase(connectionString: string, database: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${database}`;
  return url.toString();
}

function passwordOf(connectionString: string): string {
  return decodeURIComponent(new URL(connectionString).password);
}

/** The error, its String() form, its message and every `cause`, as one text to search. */
function textOfError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    parts.push(String(current), current.message);
    current = current.cause;
  }
  if (typeof current === "string") {
    parts.push(current);
  }
  return parts.join("\n");
}

/** Resolves to the error a promise rejects with; fails the test if it resolves. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("createLogin", () => {
  let postgres: StartedPostgres;

  beforeAll(async () => {
    postgres = await startPostgres({
      database: "vf_control",
      logins: [
        { name: "s4_migrator", kind: "migrator" },
        { name: "s4_app", kind: "app" },
      ],
    });
  });

  afterAll(async () => {
    await postgres.stop();
  });

  it("an app login cannot connect to another service's database", async () => {
    const otherDatabaseUrl = withDatabase(postgres.urlFor("s4_app"), "vf_approvals");

    const error = await rejectionOf(query(otherDatabaseUrl, "SELECT 1"));

    expect(errorCodeOf(error)).toBe("42501");
  });

  it("an app login is not superuser, cannot bypass RLS, create roles, create databases or replicate", async () => {
    const rows = await query(
      postgres.urlFor("s4_app"),
      `SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication
       FROM pg_roles WHERE rolname = current_user`,
    );

    expect(rows).toEqual([
      {
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
      },
    ]);
  });

  it("an app login cannot create a table in public", async () => {
    const error = await rejectionOf(
      query(postgres.urlFor("s4_app"), "CREATE TABLE t_app_denied (id int)"),
    );

    expect(errorCodeOf(error)).toBe("42501");
  });

  it("a migrator login can create a table in public and owns it", async () => {
    await query(postgres.urlFor("s4_migrator"), "CREATE TABLE t_owned (id int)");

    const rows = await query(
      postgres.adminUrl,
      "SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 't_owned'",
    );

    expect(rows.map((row) => textOf(row["tableowner"]))).toEqual(["s4_migrator"]);
  });

  it("a migrator login is not superuser and cannot bypass RLS", async () => {
    const rows = await query(
      postgres.urlFor("s4_migrator"),
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
    );

    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it("a login with bypassRls has rolbypassrls = true", async () => {
    const url = await createLogin(postgres.adminUrl, {
      database: "vf_control",
      login: { name: "s4_app_bypass", kind: "app", bypassRls: true },
    });

    const rows = await query(
      url,
      "SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user",
    );

    expect(rows).toEqual([{ rolbypassrls: true, rolsuper: false }]);
  });

  it("refuses a role name that already exists and does not change its password", async () => {
    const error = await rejectionOf(
      createLogin(postgres.adminUrl, {
        database: "vf_control",
        login: { name: "s4_app", kind: "app" },
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(textOfError(error)).toContain("s4_app");
    // The original URL still connects, so the existing login was not reset.
    const rows = await query(postgres.urlFor("s4_app"), "SELECT current_user");
    expect(rows).toEqual([{ current_user: "s4_app" }]);
  });

  it("a failed createLogin error does not contain the password", async () => {
    const error = await rejectionOf(
      createLogin(postgres.adminUrl, {
        database: "vf_control",
        login: { name: "s4_app", kind: "app" },
      }),
    );

    const text = textOfError(error);
    expect(text).not.toMatch(/[0-9a-f]{64}/);
    expect(text).not.toContain(passwordOf(postgres.urlFor("s4_app")));
    expect(text).not.toContain(passwordOf(postgres.adminUrl));
  });

  it("refuses an adminUrl with a query string, which could override the login's user", async () => {
    // pg reads ?user= and ?password= over the URL's own credentials, so a returned "app" URL
    // that kept them would connect as the superuser.
    const error = await rejectionOf(
      createLogin(`${postgres.adminUrl}?user=postgres`, {
        database: "vf_control",
        login: { name: "s4_app_query", kind: "app" },
      }),
    );

    expect(error).toBeInstanceOf(Error);
    const rows = await query(
      postgres.adminUrl,
      "SELECT 1 FROM pg_roles WHERE rolname = 's4_app_query'",
    );
    expect(rows).toEqual([]);
  });

  it("rejects an invalid name and runs no SQL for it", async () => {
    const error = await rejectionOf(
      createLogin(postgres.adminUrl, {
        database: "vf_control",
        login: { name: 'x"; DROP ROLE s4_app; --', kind: "app" },
      }),
    );

    expect(error).toBeInstanceOf(Error);
    const rows = await query(postgres.urlFor("s4_app"), "SELECT current_user");
    expect(rows).toEqual([{ current_user: "s4_app" }]);
  });

  it("each URL connects as its own login to the requested database", async () => {
    expect(Object.keys(postgres.urls).sort()).toEqual(["s4_app", "s4_migrator"]);
    for (const name of ["s4_migrator", "s4_app"]) {
      const rows = await query(
        postgres.urlFor(name),
        "SELECT current_user AS who, current_database() AS db",
      );

      expect(rows).toEqual([{ who: name, db: "vf_control" }]);
    }
  });

  it("every login gets a different password", async () => {
    const extraUrl = await createLogin(postgres.adminUrl, {
      database: "vf_control",
      login: { name: "s4_app_extra", kind: "app" },
    });

    const passwords = [
      ...Object.values(postgres.urls).map(passwordOf),
      passwordOf(extraUrl),
      passwordOf(postgres.adminUrl),
    ];

    expect(passwords.every((password) => password.length > 0)).toBe(true);
    expect(new Set(passwords).size).toBe(passwords.length);
  });
});
