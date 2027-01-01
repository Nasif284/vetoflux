import { createRequire } from "node:module";
import { join } from "node:path";
import { commandMigration } from "@vetoflux/testkit/postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../upstreams/upstreams-seed.ts";

const DATABASE = "vf_fail_mode_backfill_test";
const MIGRATION = "20270101000000_fail_mode_read_closed";
const NEW_WORKSPACE = rowId(1);

const APP_ROOT = join(import.meta.dirname, "..", "..", "..");
const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

interface IWorkspaceModes {
  id: string;
  readMode: string;
  writeMode: string;
}

interface IRowSecurity {
  enabled: boolean;
  forced: boolean;
}

function inBackfillDatabase(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${DATABASE}`;
  return parsed.toString();
}

function prisma(databaseUrl: string, ...args: string[]): Promise<void> {
  return commandMigration({
    command: process.execPath,
    args: [PRISMA_CLI, ...args],
    cwd: APP_ROOT,
    env: { PATH: process.env["PATH"] ?? "" },
  })(databaseUrl);
}

async function undoMigration(migratorUrl: string, admin: PrismaClient): Promise<void> {
  const file = `prisma/migrations/${MIGRATION}/down.sql`;
  await prisma(migratorUrl, "db", "execute", "--file", file);
  await admin.$executeRaw`DELETE FROM _prisma_migrations WHERE migration_name = ${MIGRATION}`;
}

function modes(db: PrismaClient): Promise<IWorkspaceModes[]> {
  return db.$queryRaw<IWorkspaceModes[]>`
    SELECT id::text AS id, fail_mode_read_tools AS "readMode", fail_mode_write_tools AS "writeMode"
    FROM workspaces ORDER BY slug`;
}

function rowSecurity(db: PrismaClient): Promise<IRowSecurity[]> {
  return db.$queryRaw<IRowSecurity[]>`
    SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced
    FROM pg_class WHERE oid = 'public.workspaces'::regclass`;
}

function addWorkspace(db: PrismaClient, id: string, slug: string): Promise<number> {
  return db.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, 'New', 'active', ${USER_A}::uuid, now())`;
}

describe("fail_mode_read_closed migration: the existing rows and down.sql", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let server: PrismaClient;
  let admin: PrismaClient;
  let before: IWorkspaceModes[];
  let after: IWorkspaceModes[];
  let securityAfter: IRowSecurity[];
  let afterNewInsert: IWorkspaceModes[];
  let undone: IWorkspaceModes[];
  let securityUndone: IRowSecurity[];

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    const migratorUrl = inBackfillDatabase(requireUrl(urls, "s4_migrator"));
    server = connect(adminUrl);
    // A throwaway database: undoing a migration must never touch the one other tests share.
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_fail_mode_backfill_test WITH (FORCE)`;
    await server.$executeRaw`CREATE DATABASE vf_fail_mode_backfill_test`;
    admin = connect(inBackfillDatabase(adminUrl));
    await admin.$executeRaw`CREATE EXTENSION IF NOT EXISTS citext`;
    await admin.$executeRaw`GRANT CREATE ON SCHEMA public TO s4_migrator`;

    await prisma(migratorUrl, "migrate", "deploy");
    await undoMigration(migratorUrl, admin);
    await seedUsersAndWorkspaces(admin);
    await admin.$executeRaw`
      UPDATE workspaces SET fail_mode_write_tools = 'open' WHERE id = ${WORKSPACE_B}::uuid`;
    before = await modes(admin);
    await prisma(migratorUrl, "migrate", "deploy");
    after = await modes(admin);
    securityAfter = await rowSecurity(admin);
    await addWorkspace(admin, NEW_WORKSPACE, "workspace-new");
    afterNewInsert = await modes(admin);

    await undoMigration(migratorUrl, admin);
    await addWorkspace(admin, rowId(2), "workspace-undone");
    undone = await modes(admin);
    securityUndone = await rowSecurity(admin);
  });

  afterAll(async () => {
    await admin.$disconnect();
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_fail_mode_backfill_test WITH (FORCE)`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("after the fail mode migration no workspace has read tools open", () => {
    expect(before.map((row) => row.readMode)).toEqual(["open", "open"]);
    expect(after).toEqual([
      { id: WORKSPACE_A, readMode: "closed", writeMode: "closed" },
      { id: WORKSPACE_B, readMode: "closed", writeMode: "open" },
    ]);
  });

  it("a workspace inserted without a fail mode gets read tools closed", () => {
    expect(afterNewInsert.find((row) => row.id === NEW_WORKSPACE)).toEqual({
      id: NEW_WORKSPACE,
      readMode: "closed",
      writeMode: "closed",
    });
  });

  it("row-level security is forced again after the migration and after down.sql", () => {
    expect(securityAfter).toEqual([{ enabled: true, forced: true }]);
    expect(securityUndone).toEqual([{ enabled: true, forced: true }]);
  });

  it("down.sql restores the old default and opens no existing workspace", () => {
    expect(undone.map((row) => row.readMode)).toEqual(["closed", "closed", "closed", "open"]);
  });
});
