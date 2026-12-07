import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POSTGRES_IMAGE, startPostgres, type StartedPostgres } from "./postgres.ts";

// Image used by docker-compose.yml, so tests run against the same server as local dev.
function composePostgresImage(): string {
  const path = fileURLToPath(new URL("../../../docker-compose.yml", import.meta.url));
  const text = readFileSync(path, "utf8");
  const match = /^ {2}postgres:\s*\n(?:(?: {4}.*|\s*)\n)*? {4}image:\s*(\S+)/m.exec(text);
  if (match?.[1] === undefined) {
    throw new Error("postgres image not found in docker-compose.yml");
  }
  return match[1];
}

describe("POSTGRES_IMAGE", () => {
  it("equals the postgres image in docker-compose.yml", () => {
    expect(POSTGRES_IMAGE).toBe(composePostgresImage());
  });

  it("is pinned by digest", () => {
    expect(POSTGRES_IMAGE).toContain("@sha256:");
  });
});

describe("startPostgres", () => {
  let pg: StartedPostgres;
  // Second container: custom database, password comparison and the stop() test.
  let other: StartedPostgres;
  let otherStopped = false;

  beforeAll(async () => {
    pg = await startPostgres();
    other = await startPostgres({ database: "vf_control" });
  });

  afterAll(async () => {
    await pg.stop();
    if (!otherStopped) {
      await other.stop();
    }
  });

  it("runs PostgreSQL 16", async () => {
    expect(await pg.query("show server_version")).toMatch(/^16\./);
  });

  it("uses the test database by default", async () => {
    expect(pg.database).toBe("test");
    expect(await pg.query("select current_user, current_database()")).toBe(`${pg.username}|test`);
  });

  it("uses the database given in options", async () => {
    expect(other.database).toBe("vf_control");
    expect(await other.query("select current_user, current_database()")).toBe(
      `${other.username}|vf_control`,
    );
  });

  it("builds a connectionUri that matches the other fields", () => {
    for (const c of [pg, other]) {
      const url = new URL(c.connectionUri);
      expect(url.protocol).toBe("postgresql:");
      expect(url.hostname).toBe(c.host);
      expect(Number(url.port)).toBe(c.port);
      expect(decodeURIComponent(url.username)).toBe(c.username);
      expect(decodeURIComponent(url.password)).toBe(c.password);
      expect(url.pathname).toBe(`/${c.database}`);
    }
  });

  it("uses a random password, not a well-known default", () => {
    expect(pg.password.length).toBeGreaterThanOrEqual(32);
    expect(["test", "postgres"]).not.toContain(pg.password);
    expect(other.password.length).toBeGreaterThanOrEqual(32);
    expect(pg.password).not.toBe(other.password);
  });

  it("rejects a wrong password over TCP", async () => {
    await expect(
      pg.queryAs({ username: pg.username, password: "wrong" }, "select 1"),
    ).rejects.toThrow(/password authentication failed/);
  });

  it("lets queryAs sign in as a login created by the test", async () => {
    const appUser = { username: "app_user", password: "app-user-secret-1" };
    await pg.query(`create role ${appUser.username} login password '${appUser.password}'`);
    expect(await pg.queryAs(appUser, "select current_user")).toBe("app_user");
  });

  it("rejects query with an Error for invalid SQL", async () => {
    await expect(pg.query("select from nope_table")).rejects.toThrow(Error);
  });

  // Keep this test last: it stops the second container.
  it("rejects query after stop()", async () => {
    await other.stop();
    otherStopped = true;
    await expect(other.query("select 1")).rejects.toThrow(Error);
  });
});
