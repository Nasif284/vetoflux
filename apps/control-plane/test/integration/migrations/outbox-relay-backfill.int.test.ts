import { createRequire } from "node:module";
import { join } from "node:path";
import { commandMigration } from "@vetoflux/testkit/postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { insertOutboxRow } from "../event-relay/outbox-seed.ts";
import { requireUrl, rowId, WORKSPACE_A, WORKSPACE_B } from "../upstreams/upstreams-seed.ts";

const DATABASE = "vf_outbox_backfill_test";
const MIGRATION = "20261230000000_outbox_relay";

const APP_ROOT = join(import.meta.dirname, "..", "..", "..");
const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

interface IRelayState {
  policies: { name: string; cmd: string; roles: string; qual: string | null }[];
  relayHasRights: boolean;
  systemHasRights: boolean;
  seqColumn: boolean;
  sequence: boolean;
  triggerFunction: boolean;
  trigger: boolean;
  check: boolean;
  index: boolean;
}

interface ISequencedRow {
  id: string;
  seq: bigint;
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

async function undoOutboxRelay(migratorUrl: string, admin: PrismaClient): Promise<void> {
  const file = `prisma/migrations/${MIGRATION}/down.sql`;
  await prisma(migratorUrl, "db", "execute", "--file", file);
  await admin.$executeRaw`DELETE FROM _prisma_migrations WHERE migration_name = ${MIGRATION}`;
}

async function relayState(db: PrismaClient): Promise<IRelayState> {
  const policies = await db.$queryRaw<IRelayState["policies"]>`
    SELECT policyname::text AS name, cmd::text AS cmd, roles::text AS roles, qual
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'outbox_events'
    ORDER BY policyname`;
  const rows = await db.$queryRaw<Omit<IRelayState, "policies">[]>`
    SELECT
      has_any_column_privilege('s4_relay', 'outbox_events', 'SELECT, INSERT, UPDATE, REFERENCES')
        OR has_table_privilege('s4_relay', 'outbox_events', 'DELETE, TRUNCATE')
        AS "relayHasRights",
      has_any_column_privilege('s4_system', 'outbox_events', 'SELECT, INSERT, UPDATE, REFERENCES')
        OR has_table_privilege('s4_system', 'outbox_events', 'DELETE, TRUNCATE')
        AS "systemHasRights",
      EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'outbox_events'::regclass
                AND attname = 'seq' AND NOT attisdropped) AS "seqColumn",
      to_regclass('public.outbox_events_seq') IS NOT NULL AS "sequence",
      to_regprocedure('public.outbox_events_assign_seq()') IS NOT NULL AS "triggerFunction",
      EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'outbox_events'::regclass
                AND tgname = 'outbox_events_assign_seq') AS "trigger",
      EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_outbox_events__last_error')
        AS "check",
      to_regclass('public.ix_outbox_events__workspace_id__topic__seq__unpublished') IS NOT NULL
        AS "index"`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error("test setup: no state row");
  }
  return { policies, ...row };
}

function sequencedRows(db: PrismaClient): Promise<ISequencedRow[]> {
  return db.$queryRaw<ISequencedRow[]>`
    SELECT id::text AS id, seq FROM outbox_events ORDER BY seq`;
}

// Inserted out of order: the back-fill has to sort by (created_at, id), not by physical position.
async function seedOldRows(db: PrismaClient): Promise<void> {
  const old = [
    { id: rowId(5), createdAt: "2026-12-20T09:00:03Z", workspaceId: WORKSPACE_A },
    { id: rowId(4), createdAt: "2026-12-20T09:00:02Z", workspaceId: WORKSPACE_B },
    { id: rowId(1), createdAt: "2026-12-20T09:00:04Z", workspaceId: WORKSPACE_A, sentDaysAgo: 1 },
    { id: rowId(3), createdAt: "2026-12-20T09:00:02Z", workspaceId: WORKSPACE_A },
    { id: rowId(2), createdAt: "2026-12-20T09:00:01Z", workspaceId: WORKSPACE_A },
  ];
  for (const row of old) {
    await insertOutboxRow(db, row);
  }
}

describe("outbox_relay migration: the back-fill and down.sql", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let server: PrismaClient;
  let admin: PrismaClient;
  let deployed: IRelayState;
  let undone: IRelayState;
  let backfilled: ISequencedRow[];
  let afterNewInsert: ISequencedRow[];
  let onEmptyTable: ISequencedRow[];

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    const migratorUrl = inBackfillDatabase(requireUrl(urls, "s4_migrator"));
    server = connect(adminUrl);
    // A throwaway database: undoing a migration must never touch the one other tests share.
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_outbox_backfill_test WITH (FORCE)`;
    await server.$executeRaw`CREATE DATABASE vf_outbox_backfill_test`;
    admin = connect(inBackfillDatabase(adminUrl));
    await admin.$executeRaw`CREATE EXTENSION IF NOT EXISTS citext`;
    await admin.$executeRaw`GRANT CREATE ON SCHEMA public TO s4_migrator`;

    await prisma(migratorUrl, "migrate", "deploy");
    deployed = await relayState(admin);
    await undoOutboxRelay(migratorUrl, admin);
    undone = await relayState(admin);
    await seedOldRows(admin);
    await prisma(migratorUrl, "migrate", "deploy");
    backfilled = await sequencedRows(admin);
    await insertOutboxRow(admin, { id: rowId(6), createdAt: "2020-01-01T00:00:00Z" });
    afterNewInsert = await sequencedRows(admin);

    await undoOutboxRelay(migratorUrl, admin);
    await admin.$executeRaw`TRUNCATE outbox_events`;
    await prisma(migratorUrl, "migrate", "deploy");
    await insertOutboxRow(admin, { id: rowId(7) });
    onEmptyTable = await sequencedRows(admin);
  });

  afterAll(async () => {
    await admin.$disconnect();
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_outbox_backfill_test WITH (FORCE)`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("rows from before the migration get a seq in created_at, id order", () => {
    expect(backfilled.map((row) => row.id)).toEqual([2, 3, 4, 5, 1].map(rowId));
    expect(new Set(backfilled.map((row) => row.seq)).size).toBe(5);
  });

  it("gives an event inserted after the back-fill a higher seq than every old row", () => {
    expect(afterNewInsert.map((row) => row.id)).toEqual([2, 3, 4, 5, 1, 6].map(rowId));
    expect(new Set(afterNewInsert.map((row) => row.seq)).size).toBe(6);
  });

  it("applies to an empty table and numbers the first event", () => {
    expect(onEmptyTable.map((row) => row.id)).toEqual([rowId(7)]);
    expect(typeof onEmptyTable[0]?.seq).toBe("bigint");
  });

  it("down.sql restores system_jobs and removes every new right", () => {
    expect(deployed).toMatchObject({ seqColumn: true, relayHasRights: true });
    expect(undone).toEqual({
      policies: [
        { name: "invite_acceptance_event", cmd: "INSERT", roles: "{s4_app}", qual: null },
        { name: "system_jobs", cmd: "ALL", roles: "{s4_system}", qual: "true" },
        { name: "tenant_isolation", cmd: "INSERT", roles: "{s4_app}", qual: null },
      ],
      relayHasRights: false,
      systemHasRights: false,
      seqColumn: false,
      sequence: false,
      triggerFunction: false,
      trigger: false,
      check: false,
      index: false,
    });
  });
});
