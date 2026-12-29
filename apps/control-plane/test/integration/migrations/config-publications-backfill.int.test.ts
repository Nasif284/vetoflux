import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { commandMigration } from "@vetoflux/testkit/postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { PublicationStatuses } from "../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { ConfigPublicationReasons } from "../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { requireUrl, rowId } from "../retention/retention-seed.ts";

const DATABASE = "vf_backfill_test";
const MIGRATION = "20261223000000_config_publications";
const FIRST_UNDONE = "20261223000000";

const APP_ROOT = join(import.meta.dirname, "..", "..", "..");
const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

const USER = "0190a1b2-0000-7000-8000-00000000000a";
const AGENT_ONLY = "0190a1b2-0000-7000-8000-0000000000a1";
const UPSTREAM_ONLY = "0190a1b2-0000-7000-8000-0000000000a2";
const BOTH = "0190a1b2-0000-7000-8000-0000000000a3";
const ARCHIVED_ONLY = "0190a1b2-0000-7000-8000-0000000000a4";
const EMPTY = "0190a1b2-0000-7000-8000-0000000000a5";

interface IObjects {
  table_gone: boolean;
  function_gone: boolean;
}

interface IPublicationRow {
  workspace_id: string;
  config_version: bigint;
  reason: string;
  redis_status: string;
  published_by: string | null;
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

// Later migrations build on this one, so their down.sql runs too, newest first.
async function undoFromConfigPublications(migratorUrl: string, admin: PrismaClient): Promise<void> {
  const later = readdirSync(join(APP_ROOT, "prisma", "migrations")).filter(
    (name) => /^\d{14}_/.test(name) && name > MIGRATION,
  );
  for (const name of [MIGRATION, ...later.sort()].reverse()) {
    await prisma(migratorUrl, "db", "execute", "--file", `prisma/migrations/${name}/down.sql`);
  }
  await admin.$executeRaw`
    DELETE FROM _prisma_migrations WHERE migration_name >= ${FIRST_UNDONE}`;
}

function insertWorkspace(db: PrismaClient, id: string, slug: string, configVersion: number) {
  return db.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, config_version, updated_at)
    VALUES (${id}::uuid, ${slug}, 'Test Workspace', 'active', ${USER}::uuid,
      ${configVersion}::bigint, now())`;
}

function insertAgent(db: PrismaClient, id: string, workspaceId: string, archived: boolean) {
  return db.$executeRaw`
    INSERT INTO agents (id, workspace_id, name, environment, status, archived_at, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, 'support-bot', 'production', 'active',
      CASE WHEN ${archived}::boolean THEN now() END, now())`;
}

function insertUpstream(db: PrismaClient, id: string, workspaceId: string, archived: boolean) {
  return db.$executeRaw`
    INSERT INTO upstreams (id, workspace_id, name, kind, base_url, transport, auth_type, status,
      archived_at, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, 'remote-one', 'mcp_remote',
      'https://mcp.example.com/v1', 'streamable_http', 'bearer', 'active',
      CASE WHEN ${archived}::boolean THEN now() END, now())`;
}

async function seedWorkspaces(db: PrismaClient): Promise<void> {
  await db.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${USER}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now(), 1)`;
  await insertWorkspace(db, AGENT_ONLY, "agent-only", 0);
  await insertWorkspace(db, UPSTREAM_ONLY, "upstream-only", 0);
  await insertWorkspace(db, BOTH, "agent-and-upstream", 5);
  await insertWorkspace(db, ARCHIVED_ONLY, "archived-only", 0);
  await insertWorkspace(db, EMPTY, "empty-one", 0);
  await insertAgent(db, rowId(400), AGENT_ONLY, false);
  await insertUpstream(db, rowId(401), UPSTREAM_ONLY, false);
  await insertAgent(db, rowId(402), BOTH, false);
  await insertUpstream(db, rowId(403), BOTH, false);
  await insertAgent(db, rowId(404), ARCHIVED_ONLY, true);
  await insertUpstream(db, rowId(405), ARCHIVED_ONLY, true);
}

async function objectsGone(db: PrismaClient): Promise<IObjects | undefined> {
  const rows = await db.$queryRaw<IObjects[]>`
    SELECT to_regclass('public.config_publications') IS NULL AS table_gone,
      to_regprocedure('public.config_request_publication(text)') IS NULL AS function_gone`;
  return rows[0];
}

describe("config_publications migration: down.sql and the data step", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let server: PrismaClient;
  let admin: PrismaClient;
  let afterDeploy: IObjects | undefined;
  let afterDown: IObjects | undefined;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    const migratorUrl = inBackfillDatabase(requireUrl(urls, "s4_migrator"));
    server = connect(adminUrl);
    // A throwaway database: undoing a migration must never touch the one other tests share.
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_backfill_test WITH (FORCE)`;
    await server.$executeRaw`CREATE DATABASE vf_backfill_test`;
    admin = connect(inBackfillDatabase(adminUrl));
    await admin.$executeRaw`CREATE EXTENSION IF NOT EXISTS citext`;
    await admin.$executeRaw`GRANT CREATE ON SCHEMA public TO s4_migrator`;

    await prisma(migratorUrl, "migrate", "deploy");
    afterDeploy = await objectsGone(admin);
    await undoFromConfigPublications(migratorUrl, admin);
    afterDown = await objectsGone(admin);
    await seedWorkspaces(admin);
    await prisma(migratorUrl, "migrate", "deploy");
  });

  afterAll(async () => {
    await admin.$disconnect();
    await server.$executeRaw`DROP DATABASE IF EXISTS vf_backfill_test WITH (FORCE)`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("down.sql removes the table and the function", () => {
    expect(afterDeploy).toEqual({ table_gone: false, function_gone: false });
    expect(afterDown).toEqual({ table_gone: true, function_gone: true });
  });

  it("requests one manual publication per workspace with a live agent or upstream", async () => {
    const rows = await admin.$queryRaw<IPublicationRow[]>`
      SELECT workspace_id, config_version, reason, redis_status, published_by
      FROM config_publications
      ORDER BY workspace_id`;

    const pending = {
      reason: ConfigPublicationReasons.MANUAL,
      redis_status: PublicationStatuses.PENDING,
      published_by: null,
    };
    expect(rows).toEqual([
      { workspace_id: AGENT_ONLY, config_version: 1n, ...pending },
      { workspace_id: UPSTREAM_ONLY, config_version: 1n, ...pending },
      { workspace_id: BOTH, config_version: 6n, ...pending },
    ]);
  });

  it("bumps config_version only for the workspaces it publishes", async () => {
    const rows = await admin.$queryRaw<{ id: string; config_version: bigint }[]>`
      SELECT id, config_version FROM workspaces ORDER BY id`;

    expect(rows).toEqual([
      { id: AGENT_ONLY, config_version: 1n },
      { id: UPSTREAM_ONLY, config_version: 1n },
      { id: BOTH, config_version: 6n },
      { id: ARCHIVED_ONLY, config_version: 0n },
      { id: EMPTY, config_version: 0n },
    ]);
  });

  it("leaves s4_migrator only definer_lookup on upstreams, and nothing on agents", async () => {
    const policies = await admin.$queryRaw<{ table_name: string; policy: string }[]>`
      SELECT tablename::text AS table_name, policyname::text AS policy
      FROM pg_policies
      WHERE 's4_migrator' = ANY(roles) AND tablename IN ('agents', 'upstreams')`;

    expect(policies).toEqual([{ table_name: "upstreams", policy: "definer_lookup" }]);
  });

  it("leaves row-level security forced on every table the data step touches", async () => {
    const tables = await admin.$queryRaw<{ name: string; forced: boolean }[]>`
      SELECT relname::text AS name, relforcerowsecurity AS forced
      FROM pg_class
      WHERE relnamespace = 'public'::regnamespace
        AND relname IN ('agents', 'upstreams', 'workspaces', 'config_publications')
      ORDER BY relname`;

    expect(tables).toEqual([
      { name: "agents", forced: true },
      { name: "config_publications", forced: true },
      { name: "upstreams", forced: true },
      { name: "workspaces", forced: true },
    ]);
  });
});
