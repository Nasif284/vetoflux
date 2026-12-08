import { getContainerRuntimeClient } from "testcontainers";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RYUK_IMAGE } from "../../../src/postgres/postgres-image.ts";
import { SESSION_ID, SESSION_LABEL, startPostgres } from "../../../src/postgres/start-postgres.ts";
import type { StartedPostgres } from "../../../src/postgres/start-postgres.ts";

const DATABASES = ["vf_control", "vf_approvals", "vf_audit", "vf_insights_meta"];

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

/** Counts containers, running or stopped, that testkit labelled as its own. */
async function countTestkitContainers(): Promise<number> {
  const client = await getContainerRuntimeClient();
  const containers = await client.container.dockerode.listContainers({
    all: true,
    filters: { label: [`${SESSION_LABEL}=${SESSION_ID}`] },
  });
  return containers.length;
}

describe("startPostgres", () => {
  let postgres: StartedPostgres;

  beforeAll(async () => {
    postgres = await startPostgres({ database: "vf_control", logins: [] });
  });

  afterAll(async () => {
    await postgres.stop();
  });

  it("connecting as the superuser with a wrong password is refused", async () => {
    const url = new URL(postgres.adminUrl);
    url.password = "0".repeat(64);

    const error: unknown = await query(url.toString(), "SELECT 1").catch(
      (caught: unknown) => caught,
    );

    expect(errorCodeOf(error)).toBe("28P01");
  });

  it("adminUrl connects as postgres to the requested database", async () => {
    const rows = await query(
      postgres.adminUrl,
      "SELECT current_user AS who, current_database() AS db",
    );

    expect(rows).toEqual([{ who: "postgres", db: "vf_control" }]);
  });

  it("creates the four databases from 01-databases.sql and PUBLIC has no CONNECT on them", async () => {
    const rows = await query(
      postgres.adminUrl,
      `SELECT datname, has_database_privilege('public', datname, 'CONNECT') AS public_connect
       FROM pg_database
       WHERE datname LIKE 'vf\\_%'
       ORDER BY datname`,
    );

    expect(rows.map((row) => textOf(row.datname))).toEqual([...DATABASES].sort());
    expect(rows.every((row) => row.public_connect === false)).toBe(true);
  });

  it("runs Postgres 16.16", async () => {
    const rows = await query(postgres.adminUrl, "SHOW server_version");

    expect(textOf(rows[0]?.server_version).startsWith("16.16")).toBe(true);
  });

  it('the superuser password is random, not the module default "test"', () => {
    const password = decodeURIComponent(new URL(postgres.adminUrl).password);

    expect(password).toMatch(/^[0-9a-f]{64}$/);
  });

  it("the reaper runs the digest-pinned image", async () => {
    const client = await getContainerRuntimeClient();
    const reapers = await client.container.dockerode.listContainers({
      filters: { label: ["org.testcontainers.ryuk=true"] },
    });

    expect(reapers.length).toBeGreaterThan(0);
    for (const reaper of reapers) {
      expect(reaper.Image).toBe(RYUK_IMAGE);
    }
  });

  it("urls is empty and urlFor throws on an unknown login", () => {
    expect(postgres.urls).toEqual({});
    expect(() => postgres.urlFor("nobody")).toThrow();
    // Names inherited from Object.prototype are not logins either.
    expect(() => postgres.urlFor("constructor")).toThrow();
    expect(() => postgres.urlFor("toString")).toThrow();
  });
});

describe("startPostgres with a database that does not exist", () => {
  it("fails and stops the container when the database does not exist", async () => {
    const before = await countTestkitContainers();

    const error: unknown = await startPostgres({ database: "vf_controll", logins: [] }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) {
      throw new Error("expected an Error");
    }
    expect(error.message).toContain("vf_controll");
    expect(error.message).toContain("does not exist");
    expect(await countTestkitContainers()).toBe(before);
  });
});

describe("startPostgres stop", () => {
  it("stop is idempotent and the port refuses connections afterwards", async () => {
    const started = await startPostgres({ database: "vf_control", logins: [] });

    await started.stop();
    await expect(started.stop()).resolves.toBeUndefined();

    await expect(query(started.adminUrl, "SELECT 1")).rejects.toThrow();
  });
});
