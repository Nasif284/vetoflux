import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { RELAY_FAILURE_REASON_VALUES } from "../../../src/modules/event-relay/domain/enums/relay-failure-reason.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { insertOutboxRow } from "../event-relay/outbox-seed.ts";
import {
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../upstreams/upstreams-seed.ts";

const PERMISSION_DENIED = /permission denied/i;
const UNSENT = rowId(1);
const SENT_6_DAYS_AGO = rowId(2);
const SENT_8_DAYS_AGO = rowId(3);
const SIGNATURE = "outbox_events_assign_seq()";

const RELAY_SELECT_COLUMNS = [
  "attempts",
  "created_at",
  "event_type",
  "id",
  "payload",
  "published_at",
  "schema_version",
  "seq",
  "topic",
  "workspace_id",
];
const RELAY_UPDATE_COLUMNS = ["attempts", "last_error", "published_at"];

interface IStoredRow {
  id: string;
  sent: boolean;
  attempts: number;
}

describe("outbox_relay migration: rights on outbox_events", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients = new Map<string, PrismaClient>();
  let admin: PrismaClient;

  function connect(url: string): PrismaClient {
    const existing = clients.get(url);
    if (existing !== undefined) {
      return existing;
    }
    const client = createPrismaClient(url);
    clients.set(url, client);
    return client;
  }

  const relay = (): PrismaClient => connect(requireUrl(urls, "s4_relay"));
  const system = (): PrismaClient => connect(requireUrl(urls, "s4_system"));
  const app = (): PrismaClient => connect(requireUrl(urls, "s4_app"));

  beforeAll(() => {
    admin = connect(adminUrl);
  });

  afterAll(async () => {
    await Promise.all([...clients.values()].map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    await insertOutboxRow(admin, { id: UNSENT, createdAt: "2020-01-01T00:00:00Z" });
    await insertOutboxRow(admin, { id: SENT_6_DAYS_AGO, sentDaysAgo: 6 });
    await insertOutboxRow(admin, { id: SENT_8_DAYS_AGO, sentDaysAgo: 8, workspaceId: WORKSPACE_B });
  });

  function storedRows(): Promise<IStoredRow[]> {
    return admin.$queryRaw<IStoredRow[]>`
      SELECT id::text AS id, published_at IS NOT NULL AS sent, attempts
      FROM outbox_events ORDER BY id`;
  }

  async function storedIds(): Promise<string[]> {
    return (await storedRows()).map((row) => row.id);
  }

  async function columnsWith(role: string, privilege: "SELECT" | "UPDATE"): Promise<string[]> {
    const rows = await admin.$queryRaw<{ name: string }[]>`
      SELECT a.attname::text AS name
      FROM pg_attribute AS a
      WHERE a.attrelid = 'outbox_events'::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND has_column_privilege(${role}::text::name, a.attrelid, a.attnum, ${privilege}::text)`;
    return rows.map((row) => row.name).sort();
  }

  it("s4_system cannot DELETE an unsent event, however old", async () => {
    const count = await system().$executeRaw`
      DELETE FROM outbox_events WHERE id = ${UNSENT}::uuid`;

    expect(count).toBe(0);
    expect(await storedIds()).toContain(UNSENT);
  });

  it("s4_system cannot DELETE an event sent less than 7 days ago", async () => {
    const count = await system().$executeRaw`DELETE FROM outbox_events`;

    expect(count).toBe(1);
    expect(await storedIds()).toEqual([UNSENT, SENT_6_DAYS_AGO]);
  });

  it("s4_relay cannot change a sent event, not even back to unsent", async () => {
    const before = await storedRows();

    const unsent = await relay().$executeRaw`
      UPDATE outbox_events SET published_at = NULL WHERE published_at IS NOT NULL`;
    const retried = await relay().$executeRaw`
      UPDATE outbox_events SET attempts = attempts + 1 WHERE published_at IS NOT NULL`;

    expect([unsent, retried]).toEqual([0, 0]);
    expect(await storedRows()).toEqual(before);
    // The control: the same login does change a row that is still unsent.
    await expect(relay().$executeRaw`UPDATE outbox_events SET published_at = now()`).resolves.toBe(
      1,
    );
  });

  it("s4_relay cannot UPDATE payload, topic, event_type, workspace_id or seq", async () => {
    const updates = [
      () => relay().$executeRaw`UPDATE outbox_events SET payload = decode('00', 'hex')`,
      () => relay().$executeRaw`UPDATE outbox_events SET topic = 'vf.tool-changes.v1'`,
      () => relay().$executeRaw`UPDATE outbox_events SET event_type = 'key.created'`,
      () => relay().$executeRaw`UPDATE outbox_events SET workspace_id = ${WORKSPACE_B}::uuid`,
      () => relay().$executeRaw`UPDATE outbox_events SET seq = 1`,
    ];

    for (const update of updates) {
      await expect(update()).rejects.toThrow(PERMISSION_DENIED);
    }
  });

  it("s4_relay cannot INSERT or DELETE an event, or SELECT last_error", async () => {
    await expect(insertOutboxRow(relay(), { id: rowId(9) })).rejects.toThrow(PERMISSION_DENIED);
    await expect(relay().$executeRaw`DELETE FROM outbox_events`).rejects.toThrow(PERMISSION_DENIED);
    await expect(relay().$queryRaw`SELECT last_error FROM outbox_events`).rejects.toThrow(
      PERMISSION_DENIED,
    );
  });

  it("s4_app cannot INSERT a seq, use the sequence, or SELECT outbox_events", async () => {
    const context = { workspaceId: WORKSPACE_A, userId: USER_A };
    const insertWithSeq = withWorkspace(
      app(),
      context,
      (tx) => tx.$executeRaw`
        INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload, seq)
        VALUES (${rowId(9)}::uuid, ${WORKSPACE_A}::uuid, 'vf.config-changes.v1', 'key.revoked', 1,
                decode('00', 'hex'), 1)`,
    );

    await expect(insertWithSeq).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      app().$queryRaw`SELECT nextval('public.outbox_events_seq')::text AS v`,
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(app(), context, (tx) => tx.$queryRaw`SELECT id FROM outbox_events`),
    ).rejects.toThrow(PERMISSION_DENIED);
    const usable = await admin.$queryRaw<{ role: string }[]>`
      SELECT r.rolname::text AS role FROM pg_roles AS r
      WHERE r.rolname IN ('s4_app', 's4_system', 's4_publisher', 's4_relay')
        AND has_sequence_privilege(r.rolname, 'public.outbox_events_seq', 'USAGE, SELECT, UPDATE')`;
    expect(usable).toEqual([]);
  });

  it("s4_publisher still has no right on outbox_events", async () => {
    // Naming the new column also proves the rights are checked after the migration.
    const rows = await admin.$queryRaw<{ any: boolean; seq: boolean }[]>`
      SELECT has_any_column_privilege('s4_publisher', 'outbox_events',
                                      'SELECT, INSERT, UPDATE, REFERENCES')
             OR has_table_privilege('s4_publisher', 'outbox_events', 'DELETE, TRUNCATE') AS "any",
             has_column_privilege('s4_publisher', 'outbox_events', 'seq', 'SELECT') AS "seq"`;

    expect(rows).toEqual([{ any: false, seq: false }]);
  });

  it("s4_system cannot UPDATE outbox_events, so the email worker cannot mark an event as sent", async () => {
    await expect(
      system().$executeRaw`UPDATE outbox_events SET published_at = now()`,
    ).rejects.toThrow(PERMISSION_DENIED);
    expect(await columnsWith("s4_system", "UPDATE")).toEqual([]);
    expect(await columnsWith("s4_system", "SELECT")).toEqual(["id", "published_at"]);
  });

  it("s4_system sees no event that is unsent or sent less than 7 days ago", async () => {
    const rows = await system().$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM outbox_events`;

    expect(rows).toEqual([{ id: SENT_8_DAYS_AGO }]);
  });

  it("s4_relay has no right on any other table", async () => {
    const rows = await admin.$queryRaw<{ name: string }[]>`
      SELECT c.relname::text AS name
      FROM pg_class AS c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND (has_any_column_privilege('s4_relay', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
             OR has_table_privilege('s4_relay', c.oid, 'DELETE, TRUNCATE, TRIGGER'))`;

    expect(rows).toEqual([{ name: "outbox_events" }]);
  });

  it("s4_relay can SELECT and UPDATE exactly its columns", async () => {
    expect(await columnsWith("s4_relay", "SELECT")).toEqual(RELAY_SELECT_COLUMNS);
    expect(await columnsWith("s4_relay", "UPDATE")).toEqual(RELAY_UPDATE_COLUMNS);
  });

  it("s4_relay reads every workspace's unsent events without a context, and no sent one", async () => {
    await insertOutboxRow(admin, { id: rowId(4), workspaceId: WORKSPACE_B });

    const rows = await relay().$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM outbox_events ORDER BY id`;

    expect(rows.map((row) => row.id)).toEqual([UNSENT, rowId(4)]);
  });

  it("s4_relay cannot back-date an event, so the clean-up cannot delete it early", async () => {
    await expect(
      relay().$executeRaw`UPDATE outbox_events SET published_at = '2000-01-01'::timestamptz`,
    ).rejects.toThrow(/row-level security/);

    expect((await storedRows()).find((row) => row.id === UNSENT)?.sent).toBe(false);
  });

  it.each([
    ["schema_version", { schemaVersion: 0 }],
    ["schema_version", { schemaVersion: -1 }],
    ["payload", { payload: new Uint8Array(1_000_001) }],
    ["workspace_id", { workspaceId: "00000000-0000-0000-0000-000000000001" }],
  ])("refuses an event the relay could not read: a bad %s", async (column, bad) => {
    await expect(insertOutboxRow(admin, { id: rowId(9), ...bad })).rejects.toThrow(
      new RegExp(`ck_outbox_events__${column}`),
    );
  });

  it("an insert gives up after 2 s when another login holds the workspace's lock", async () => {
    await admin.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtextextended('outbox-write:' || ${WORKSPACE_A}::text, 0))`;
        await expect(insertOutboxRow(admin, { id: rowId(9) })).rejects.toThrow(/lock timeout/);
      },
      { timeout: 10_000 },
    );
  });

  it("has exactly these policies on outbox_events", async () => {
    const rows = await admin.$queryRaw<{ name: string; cmd: string; roles: string }[]>`
      SELECT policyname::text AS name, cmd::text AS cmd, roles::text AS roles
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'outbox_events'
      ORDER BY policyname`;

    expect(rows).toEqual([
      { name: "invite_acceptance_event", cmd: "INSERT", roles: "{s4_app}" },
      { name: "outbox_relay_read", cmd: "SELECT", roles: "{s4_relay}" },
      { name: "outbox_relay_stamp", cmd: "UPDATE", roles: "{s4_relay}" },
      { name: "retention_delete", cmd: "DELETE", roles: "{s4_system}" },
      { name: "retention_read", cmd: "SELECT", roles: "{s4_system}" },
      { name: "tenant_isolation", cmd: "INSERT", roles: "{s4_app}" },
    ]);
  });

  it("assigns seq through a definer function that PUBLIC cannot execute", async () => {
    const functions = await admin.$queryRaw<{ definer: boolean; owner: string; pinned: boolean }[]>`
      SELECT p.prosecdef AS definer, pg_get_userbyid(p.proowner)::text AS owner,
             EXISTS (SELECT 1 FROM unnest(p.proconfig) AS c WHERE c LIKE 'search_path=%') AS pinned
      FROM pg_proc AS p WHERE p.oid = ${SIGNATURE}::text::regprocedure`;
    // A NULL proacl means the default, which lets PUBLIC execute, so expand it.
    const publicGrants = await admin.$queryRaw<unknown[]>`
      SELECT 1 AS granted
      FROM pg_proc AS p, aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
      WHERE p.oid = ${SIGNATURE}::text::regprocedure AND acl.grantee = 0`;

    expect(functions).toEqual([{ definer: true, owner: "s4_migrator", pinned: true }]);
    expect(publicGrants).toEqual([]);
  });

  it("refuses free text in last_error and accepts every relay failure reason", async () => {
    await expect(
      relay().$executeRaw`
        UPDATE outbox_events SET last_error = 'broker said: user alice is not allowed'`,
    ).rejects.toThrow(/ck_outbox_events__last_error/);

    for (const reason of RELAY_FAILURE_REASON_VALUES) {
      await expect(
        relay().$executeRaw`UPDATE outbox_events SET last_error = ${reason}`,
      ).resolves.toBe(1);
    }
  });

  it("keeps row-level security forced after the back-fill", async () => {
    const rows = await admin.$queryRaw<{ enabled: boolean; forced: boolean; seq: boolean }[]>`
      SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             EXISTS (SELECT 1 FROM pg_attribute AS a
                     WHERE a.attrelid = c.oid AND a.attname = 'seq' AND a.attnotnull) AS seq
      FROM pg_class AS c WHERE c.oid = 'outbox_events'::regclass`;

    expect(rows).toEqual([{ enabled: true, forced: true, seq: true }]);
  });
});
