import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const EMAIL_A = "alice@example.com";

const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

interface IdRow {
  id: string;
}

interface CountRow {
  n: bigint;
}

interface TextRow {
  v: string | null;
}

async function onlyRow<T>(rows: Promise<T[]>): Promise<T> {
  const row = (await rows)[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row;
}

interface EmailOptions {
  workspaceId?: string | null;
  template?: string;
  status?: string;
  withPayload?: boolean;
  attempts?: number;
  lastError?: string | null;
}

// Admin seeding: the superuser bypasses RLS and may set every column.
function insertEmail(db: Queryable, id: string, options: EmailOptions = {}): Promise<number> {
  const workspaceId = options.workspaceId ?? null;
  const template = options.template ?? "password_reset";
  const status = options.status ?? "queued";
  const withPayload = options.withPayload ?? status === "queued";
  const attempts = options.attempts ?? 0;
  const lastError = options.lastError ?? null;
  return db.$executeRaw`
    INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc, status, attempts, last_error)
    VALUES (${id}::uuid, ${workspaceId}::uuid, 'someone@example.com'::citext, ${template},
            CASE WHEN ${withPayload}::boolean THEN decode('00', 'hex') END,
            ${status}, ${attempts}::integer, ${lastError})`;
}

// What s4_app may insert: no next_attempt_at, the database sets it.
function insertInviteEmailAsApp(db: Queryable, id: string, workspaceId: string): Promise<number> {
  return db.$executeRaw`
    INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc)
    VALUES (${id}::uuid, ${workspaceId}::uuid, 'invitee@example.com'::citext, 'invite',
            decode('00', 'hex'))`;
}

function ids(rows: IdRow[]): string[] {
  return rows.map((row) => row.id);
}

describe("email-delivery migration: outbox columns, checks and the s4_system login", () => {
  const { adminUrl, urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const systemUrl = requireUrl(urls, "s4_system");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let system: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(appUrl);
    system = connect(systemUrl);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces, outbox_events, email_outbox CASCADE`;
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
      VALUES (${USER_A}::uuid, ${EMAIL_A}::citext, 'Alice', 'stamp', now(), now(), 1)`;
    await admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${WORKSPACE_A}::uuid, 'workspace-a', 'A', 'active', ${USER_A}::uuid, now()),
             (${WORKSPACE_B}::uuid, 'workspace-b', 'B', 'active', ${USER_A}::uuid, now())`;
  });

  describe("s4_system: email_outbox, plus only the clean-up rights elsewhere", () => {
    const reads: [string, (db: Queryable) => Promise<CountRow[]>][] = [
      ["users", (db) => db.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM users`],
      ["workspaces", (db) => db.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM workspaces`],
      ["memberships", (db) => db.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM memberships`],
      [
        "refresh_tokens",
        (db) => db.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM refresh_tokens`,
      ],
      ["outbox_events", (db) => db.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM outbox_events`],
    ];

    for (const [table, read] of reads) {
      it(`s4_system cannot SELECT ${table}`, async () => {
        await expect(read(system)).rejects.toThrow(/permission denied/i);
      });
    }

    // The clean-up job may read only ids and timestamps, never an address, token or stored result.
    const privateColumns: [string, (db: Queryable) => Promise<unknown>][] = [
      ["invites.email", (db) => db.$queryRaw`SELECT email FROM invites`],
      ["invites.token_hash", (db) => db.$queryRaw`SELECT token_hash FROM invites`],
      ["signup_requests.email", (db) => db.$queryRaw`SELECT email FROM signup_requests`],
      ["signup_requests.token_hash", (db) => db.$queryRaw`SELECT token_hash FROM signup_requests`],
      [
        "signup_requests.requested_ip",
        (db) => db.$queryRaw`SELECT requested_ip FROM signup_requests`,
      ],
      [
        "idempotency_keys.request_hash",
        (db) => db.$queryRaw`SELECT request_hash FROM idempotency_keys`,
      ],
      ["idempotency_keys.result", (db) => db.$queryRaw`SELECT result FROM idempotency_keys`],
      ["idempotency_keys.key", (db) => db.$queryRaw`SELECT key FROM idempotency_keys`],
    ];

    for (const [column, read] of privateColumns) {
      it(`s4_system cannot read ${column}`, async () => {
        await expect(read(system)).rejects.toThrow(/permission denied/i);
      });
    }

    it("s4_system's table privileges outside email_outbox are exactly DELETE on the three clean-up tables", async () => {
      const rows = await admin.$queryRaw<{ table_name: string; privilege: string }[]>`
        SELECT c.relname::text AS table_name, p.privilege
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(privilege)
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND c.relname NOT IN ('email_outbox', '_prisma_migrations')
          AND has_table_privilege('s4_system', c.oid, p.privilege)
        ORDER BY 1, 2`;
      const tables = await onlyRow(
        admin.$queryRaw<CountRow[]>`
          SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r'
            AND c.relname NOT IN ('email_outbox', '_prisma_migrations')`,
      );

      expect(tables.n).toBeGreaterThan(0n);
      expect(rows).toEqual([
        { table_name: "idempotency_keys", privilege: "DELETE" },
        { table_name: "invites", privilege: "DELETE" },
        { table_name: "signup_requests", privilege: "DELETE" },
      ]);
    });

    it("s4_system's column privileges outside email_outbox are exactly SELECT on the ids and timestamps the clean-up reads", async () => {
      const rows = await admin.$queryRaw<
        { table_name: string; column_name: string; privilege: string }[]
      >`
          SELECT c.relname::text AS table_name, a.attname::text AS column_name, p.privilege
          FROM pg_attribute a
          JOIN pg_class c ON c.oid = a.attrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE']) AS p(privilege)
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
            AND c.relname NOT IN ('email_outbox', '_prisma_migrations')
            AND has_column_privilege('s4_system', c.oid, a.attnum, p.privilege)
          ORDER BY 1, 2, 3`;

      expect(rows).toEqual([
        { table_name: "idempotency_keys", column_name: "expires_at", privilege: "SELECT" },
        { table_name: "idempotency_keys", column_name: "id", privilege: "SELECT" },
        { table_name: "invites", column_name: "accepted_at", privilege: "SELECT" },
        { table_name: "invites", column_name: "expires_at", privilege: "SELECT" },
        { table_name: "invites", column_name: "id", privilege: "SELECT" },
        { table_name: "signup_requests", column_name: "created_at", privilege: "SELECT" },
        { table_name: "signup_requests", column_name: "id", privilege: "SELECT" },
      ]);
    });

    it("s4_system cannot execute any identity_ or workspaces_ function", async () => {
      const rows = await admin.$queryRaw<{ name: string; executable: boolean }[]>`
        SELECT p.proname::text AS name, has_function_privilege('s4_system', p.oid, 'EXECUTE') AS executable
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND (starts_with(p.proname, 'identity_') OR starts_with(p.proname, 'workspaces_'))`;

      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((row) => row.executable)).toEqual([]);
    });

    it("the s4_system login is not a superuser, not BYPASSRLS, and owns no tables", async () => {
      const role = await onlyRow(
        admin.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean; rolcanlogin: boolean }[]>`
          SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = 's4_system'`,
      );
      const owned = await onlyRow(
        admin.$queryRaw<CountRow[]>`
          SELECT count(*) AS n FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
          WHERE r.rolname = 's4_system'`,
      );

      expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcanlogin: true });
      expect(owned.n).toBe(0n);
    });
  });

  describe("s4_system: email_outbox rights", () => {
    const ROW_ACCOUNT = rowId(200);
    const ROW_INVITE_A = rowId(201);
    const ROW_INVITE_B = rowId(202);

    it("s4_system cannot INSERT into email_outbox", async () => {
      await expect(insertEmail(system, rowId(210))).rejects.toThrow(/permission denied/i);
    });

    it("s4_system cannot DELETE a new email (only the retention rule's old ones)", async () => {
      await insertEmail(admin, ROW_ACCOUNT);

      await expect(system.$executeRaw`DELETE FROM email_outbox`).resolves.toBe(0);
      const left = await onlyRow(
        admin.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM email_outbox`,
      );
      expect(left.n).toBe(1n);
    });

    it("s4_system cannot TRUNCATE email_outbox", async () => {
      await expect(system.$executeRaw`TRUNCATE email_outbox`).rejects.toThrow(/permission denied/i);
    });

    const forbiddenUpdates: [string, (db: Queryable) => Promise<number>][] = [
      [
        "to_email",
        (db) => db.$executeRaw`UPDATE email_outbox SET to_email = 'x@example.com'::citext`,
      ],
      ["template", (db) => db.$executeRaw`UPDATE email_outbox SET template = 'invite'`],
      [
        "workspace_id",
        (db) => db.$executeRaw`UPDATE email_outbox SET workspace_id = ${WORKSPACE_B}::uuid`,
      ],
      ["created_at", (db) => db.$executeRaw`UPDATE email_outbox SET created_at = now()`],
      ["id", (db) => db.$executeRaw`UPDATE email_outbox SET id = ${rowId(299)}::uuid`],
    ];

    for (const [column, update] of forbiddenUpdates) {
      it(`s4_system cannot update ${column}`, async () => {
        await insertEmail(admin, ROW_ACCOUNT);

        await expect(update(system)).rejects.toThrow(/permission denied/i);
      });
    }

    it("s4_system sees every row, account emails and invite emails of two workspaces, without any app.* setting", async () => {
      await insertEmail(admin, ROW_ACCOUNT);
      await insertEmail(admin, ROW_INVITE_A, { workspaceId: WORKSPACE_A, template: "invite" });
      await insertEmail(admin, ROW_INVITE_B, { workspaceId: WORKSPACE_B, template: "invite" });

      const rows = await system.$queryRaw<
        IdRow[]
      >`SELECT id::text AS id FROM email_outbox ORDER BY id`;

      expect(ids(rows)).toEqual([ROW_ACCOUNT, ROW_INVITE_A, ROW_INVITE_B]);
    });

    it("s4_system can mark a row sent, clear the payload and set sent_at and provider_message_id", async () => {
      await insertEmail(admin, ROW_INVITE_A, { workspaceId: WORKSPACE_A, template: "invite" });

      const changed = await system.$executeRaw`
        UPDATE email_outbox
        SET status = 'sent', attempts = 1, last_error = NULL, provider_message_id = 'msg-1',
            sent_at = now(), payload_enc = NULL, next_attempt_at = now()
        WHERE id = ${ROW_INVITE_A}::uuid`;

      const row = await onlyRow(
        admin.$queryRaw<{ status: string; payload_null: boolean; message: string | null }[]>`
          SELECT status, payload_enc IS NULL AS payload_null, provider_message_id AS message
          FROM email_outbox WHERE id = ${ROW_INVITE_A}::uuid`,
      );
      expect(changed).toBe(1);
      expect(row).toEqual({ status: "sent", payload_null: true, message: "msg-1" });
    });

    it("s4_system can claim a due row with FOR UPDATE SKIP LOCKED, and a second claim skips the locked row", async () => {
      await insertEmail(admin, ROW_ACCOUNT);
      await insertEmail(admin, ROW_INVITE_A, { workspaceId: WORKSPACE_A, template: "invite" });

      const claimOne = (db: Queryable): Promise<IdRow[]> =>
        db.$queryRaw<IdRow[]>`
          SELECT id::text AS id FROM email_outbox
          WHERE status = 'queued' AND next_attempt_at <= now()
          ORDER BY next_attempt_at, created_at, id
          LIMIT 1 FOR UPDATE SKIP LOCKED`;

      const claimed = await system.$transaction(async (first) => {
        const one = await claimOne(first);
        const two = await system.$transaction((second) => claimOne(second));
        return [ids(one), ids(two)];
      });

      const [firstClaim, secondClaim] = claimed;
      expect(firstClaim).toHaveLength(1);
      expect(secondClaim).toHaveLength(1);
      expect(firstClaim).not.toEqual(secondClaim);
    });
  });

  describe("email_outbox: payload check", () => {
    it("refuses a queued row without a payload", async () => {
      await expect(
        insertEmail(admin, rowId(220), { status: "queued", withPayload: false }),
      ).rejects.toThrow(/ck_email_outbox__payload/);
    });

    for (const status of ["sent", "failed"]) {
      it(`refuses a '${status}' row that still has a payload`, async () => {
        await expect(insertEmail(admin, rowId(221), { status, withPayload: true })).rejects.toThrow(
          /ck_email_outbox__payload/,
        );
      });

      it(`accepts a '${status}' row without a payload`, async () => {
        await expect(insertEmail(admin, rowId(222), { status, withPayload: false })).resolves.toBe(
          1,
        );
      });
    }

    it("accepts a queued row with a payload", async () => {
      await expect(
        insertEmail(admin, rowId(223), { status: "queued", withPayload: true }),
      ).resolves.toBe(1);
    });

    it("refuses clearing the payload of a row that stays queued", async () => {
      await insertEmail(admin, rowId(224));

      await expect(
        system.$executeRaw`UPDATE email_outbox SET payload_enc = NULL WHERE id = ${rowId(224)}::uuid`,
      ).rejects.toThrow(/ck_email_outbox__payload/);
    });
  });

  describe("email_outbox: last_error check", () => {
    for (const lastError of [
      "provider said: mailbox bob@example.com unknown",
      "",
      "Timeout",
      "unknown_category",
    ]) {
      it(`refuses last_error '${lastError}'`, async () => {
        await expect(insertEmail(admin, rowId(230), { lastError })).rejects.toThrow(
          /ck_email_outbox__last_error/,
        );
      });
    }

    for (const lastError of [
      "provider_rejected",
      "provider_unavailable",
      "timeout",
      "payload_unreadable",
      "link_expired",
      "link_off_origin",
      "row_invalid",
    ]) {
      it(`accepts last_error '${lastError}'`, async () => {
        await expect(insertEmail(admin, rowId(231), { lastError })).resolves.toBe(1);
      });
    }

    it("accepts a null last_error", async () => {
      await expect(insertEmail(admin, rowId(232), { lastError: null })).resolves.toBe(1);
    });
  });

  describe("email_outbox: attempts check", () => {
    for (const attempts of [-1, 9]) {
      it(`refuses attempts = ${String(attempts)}`, async () => {
        await expect(insertEmail(admin, rowId(240), { attempts })).rejects.toThrow(
          /ck_email_outbox__attempts/,
        );
      });
    }

    for (const attempts of [0, 8]) {
      it(`accepts attempts = ${String(attempts)}`, async () => {
        await expect(insertEmail(admin, rowId(241), { attempts })).resolves.toBe(1);
      });
    }
  });

  describe("email_outbox: next_attempt_at and indexes", () => {
    it("next_attempt_at is NOT NULL with a default of now()", async () => {
      const column = await onlyRow(
        admin.$queryRaw<{ is_nullable: string; column_default: string | null }[]>`
          SELECT is_nullable::text AS is_nullable, column_default::text AS column_default
          FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'email_outbox'
            AND column_name = 'next_attempt_at'`,
      );

      expect(column.is_nullable).toBe("NO");
      expect(column.column_default).toMatch(/now\(\)|CURRENT_TIMESTAMP/i);
    });

    it("has an index on (status, next_attempt_at) and no longer the (status, created_at) index", async () => {
      const indexes = await admin.$queryRaw<{ indexname: string; indexdef: string }[]>`
        SELECT indexname::text AS indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'email_outbox'`;

      const names = indexes.map((index) => index.indexname);
      const added = indexes.find(
        (index) => index.indexname === "ix_email_outbox__status__next_attempt_at",
      );
      expect(added?.indexdef).toMatch(/\(status, next_attempt_at\)/);
      expect(names).not.toContain("ix_email_outbox__status__created_at");
      expect(names).toContain("ix_email_outbox__workspace_id");
    });
  });

  describe("policies", () => {
    it("email_outbox has policies for s4_system on DELETE, SELECT and UPDATE", async () => {
      const rows = await admin.$queryRaw<{ cmd: string }[]>`
        SELECT cmd::text AS cmd FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'email_outbox'
          AND roles = ARRAY['s4_system']::name[]
        ORDER BY cmd`;

      expect(rows.map((row) => row.cmd)).toEqual(["DELETE", "SELECT", "UPDATE"]);
    });

    it("no email_outbox policy for s4_system allows INSERT, and only retention_delete allows DELETE", async () => {
      const rows = await admin.$queryRaw<{ policyname: string; cmd: string }[]>`
        SELECT policyname::text AS policyname, cmd::text AS cmd FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'email_outbox'
          AND 's4_system' = ANY (roles) AND cmd IN ('INSERT', 'DELETE', 'ALL')`;

      expect(rows).toEqual([{ policyname: "retention_delete", cmd: "DELETE" }]);
    });

    it("outbox_events has the system_jobs policy FOR ALL TO s4_system", async () => {
      const row = await onlyRow(
        admin.$queryRaw<{ cmd: string; roles: string }[]>`
          SELECT cmd::text AS cmd, roles::text AS roles FROM pg_policies
          WHERE schemaname = 'public' AND tablename = 'outbox_events' AND policyname = 'system_jobs'`,
      );

      expect(row).toEqual({ cmd: "ALL", roles: "{s4_system}" });
    });

    it("s4_system still has no grant on outbox_events, even with the policy in place", async () => {
      await expect(
        system.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM outbox_events`,
      ).rejects.toThrow(/permission denied/i);
    });
  });

  describe("s4_app after the migration", () => {
    const context = { workspaceId: WORKSPACE_A, userId: USER_A };

    it("s4_app still cannot SELECT, UPDATE or DELETE email_outbox", async () => {
      await expect(
        withWorkspace(
          app,
          context,
          (tx) => tx.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM email_outbox`,
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        withWorkspace(
          app,
          context,
          (tx) => tx.$executeRaw`UPDATE email_outbox SET status = 'sent'`,
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        withWorkspace(app, context, (tx) => tx.$executeRaw`DELETE FROM email_outbox`),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app can still queue an invite email in its workspace without next_attempt_at, and the database sets it", async () => {
      await withWorkspace(app, context, (tx) =>
        insertInviteEmailAsApp(tx, rowId(250), WORKSPACE_A),
      );

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT next_attempt_at::text AS v FROM email_outbox WHERE id = ${rowId(250)}::uuid`,
      );
      expect(row.v).not.toBeNull();
    });
  });
});
