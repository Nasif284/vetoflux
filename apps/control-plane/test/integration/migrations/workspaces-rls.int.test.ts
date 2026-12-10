import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser, withWorkspace } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import type { TransactionClient } from "../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const USER_D = "0190a1b2-0000-7000-8000-00000000000d";

const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";
const EMAIL_C = "carol@example.com";
const EMAIL_D = "dave@example.com";

// WORKSPACE_A and WORKSPACE_B are seeded with an owner. WORKSPACE_FRESH (created by user A) and
// WORKSPACE_OF_B_FRESH (created by user B) have no membership yet.
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const WORKSPACE_FRESH = "0190a1b2-0000-7000-8000-0000000000cc";
const WORKSPACE_OF_B_FRESH = "0190a1b2-0000-7000-8000-0000000000dd";

const TOKEN_HASH_A = "a1".repeat(32);
const TOKEN_HASH_B = "b1".repeat(32);
const TOKEN_HASH_UNKNOWN = "f0".repeat(32);

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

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

const MEMBERSHIP_A = rowId(1);
const MEMBERSHIP_B = rowId(2);
const MEMBERSHIP_D = rowId(3);
const INVITE_A = rowId(10);
const INVITE_B = rowId(11);
const KEY_A = rowId(20);
const KEY_B = rowId(21);

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY_MS);
}

function hoursFromNow(hours: number): Date {
  return new Date(Date.now() + hours * HOUR_MS);
}

interface IdRow {
  id: string;
}

interface CountRow {
  n: bigint;
}

interface SmallCountRow {
  n: number;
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

function insertUser(
  db: Queryable,
  id: string,
  email: string,
  displayName: string,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${id}::uuid, ${email}::citext, ${displayName}, 'stamp', now(), now(), 1)`;
}

interface WorkspaceOptions {
  name?: string;
  status?: string;
}

// The columns s4_app may insert. Also used by the admin client for seeding.
function insertWorkspace(
  db: Queryable,
  id: string,
  slug: string,
  createdBy: string,
  options: WorkspaceOptions = {},
): Promise<number> {
  const name = options.name ?? "Test Workspace";
  const status = options.status ?? "active";
  return db.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, ${name}, ${status}, ${createdBy}::uuid, now())`;
}

function insertMembership(
  db: Queryable,
  id: string,
  workspaceId: string,
  userId: string,
  role: string,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO memberships (id, workspace_id, user_id, role, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${userId}::uuid, ${role}, now())`;
}

interface InviteOptions {
  createdAt?: Date | null;
  expiresAt?: Date;
}

// Admin seeding: may set created_at, which s4_app may not.
function insertInvite(
  db: Queryable,
  id: string,
  workspaceId: string,
  email: string,
  role: string,
  hashHex: string,
  options: InviteOptions = {},
): Promise<number> {
  const createdAt = options.createdAt ?? null;
  const expiresAt = options.expiresAt ?? daysFromNow(3);
  return db.$executeRaw`
    INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by, created_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${email}::citext, ${role}, decode(${hashHex}, 'hex'),
            ${expiresAt}::timestamptz, ${USER_A}::uuid, COALESCE(${createdAt}::timestamptz, now()))`;
}

// What s4_app may insert: created_at is not in its column grant.
function insertInviteAsApp(
  db: Queryable,
  id: string,
  workspaceId: string,
  email: string,
  role: string,
  hashHex: string,
  expiresAt: Date = daysFromNow(7),
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${email}::citext, ${role}, decode(${hashHex}, 'hex'),
            ${expiresAt}::timestamptz, ${USER_A}::uuid)`;
}

interface KeyOptions {
  key?: string;
  scope?: string;
  requestHashHex?: string;
  expiresAt?: Date;
}

function insertKey(
  db: Queryable,
  id: string,
  userId: string,
  options: KeyOptions = {},
): Promise<number> {
  const key = options.key ?? `key-${id}`;
  const scope = options.scope ?? "POST /workspaces";
  const requestHashHex = options.requestHashHex ?? "ab".repeat(32);
  const expiresAt = options.expiresAt ?? hoursFromNow(24);
  return db.$executeRaw`
    INSERT INTO idempotency_keys (id, user_id, scope, key, request_hash, expires_at)
    VALUES (${id}::uuid, ${userId}::uuid, ${scope}, ${key}, decode(${requestHashHex}, 'hex'),
            ${expiresAt}::timestamptz)`;
}

function insertOutbox(
  db: Queryable,
  id: string,
  workspaceId: string | null,
  template: string,
  createdAt: Date | null = null,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc, created_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, 'someone@example.com'::citext, ${template},
            decode('00', 'hex'), COALESCE(${createdAt}::timestamptz, now()))`;
}

function insertEvent(
  db: Queryable,
  id: string,
  workspaceId: string,
  eventType: string,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload)
    VALUES (${id}::uuid, ${workspaceId}::uuid, 'vf.config', ${eventType}, 1, decode('00', 'hex'))`;
}

interface InviteContext {
  userId: string;
  tokenHashHex: string;
}

/** Runs `work` in one transaction with the user and the invite token hash set, and no workspace. */
function withInviteToken<T>(
  db: PrismaClient,
  context: InviteContext,
  work: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${context.userId}, true)`;
    await tx.$queryRaw`SELECT set_config('app.invite_token_hash', ${context.tokenHashHex}, true)`;
    return work(tx);
  });
}

function markInviteAccepted(tx: Queryable, userId: string): Promise<number> {
  return tx.$executeRaw`UPDATE invites SET accepted_at = now(), accepted_by = ${userId}::uuid`;
}

function ids(rows: IdRow[]): string[] {
  return rows.map((row) => row.id);
}

describe("workspaces migration: row-level security, grants, functions, outbox and checks", () => {
  const { adminUrl, urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string, options?: { maxConnections?: number }): PrismaClient {
    const client = createPrismaClient(url, options);
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(appUrl);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  // The admin login is a superuser, so seeding and clean-up bypass RLS.
  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces, outbox_events CASCADE`;
    await insertUser(admin, USER_A, EMAIL_A, "Alice");
    await insertUser(admin, USER_B, EMAIL_B, "Bob");
    await insertUser(admin, USER_C, EMAIL_C, "Carol");
    await insertUser(admin, USER_D, EMAIL_D, "Dave");
    await insertWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
    await insertWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
    await insertWorkspace(admin, WORKSPACE_FRESH, "workspace-fresh", USER_A);
    await insertWorkspace(admin, WORKSPACE_OF_B_FRESH, "workspace-of-b-fresh", USER_B);
    await insertMembership(admin, MEMBERSHIP_A, WORKSPACE_A, USER_A, "owner");
    await insertMembership(admin, MEMBERSHIP_B, WORKSPACE_B, USER_B, "owner");
    await insertMembership(admin, MEMBERSHIP_D, WORKSPACE_A, USER_D, "viewer");
    await insertInvite(admin, INVITE_A, WORKSPACE_A, EMAIL_C, "viewer", TOKEN_HASH_A);
    await insertInvite(admin, INVITE_B, WORKSPACE_B, EMAIL_C, "viewer", TOKEN_HASH_B);
    await insertKey(admin, KEY_A, USER_A);
    await insertKey(admin, KEY_B, USER_B);
  });

  async function adminCount(query: Promise<CountRow[]>): Promise<bigint> {
    return (await onlyRow(query)).n;
  }

  describe("tenant isolation across workspaces", () => {
    it("with workspace A's context, s4_app cannot read, update or delete workspace B's workspace row", async () => {
      const context = { workspaceId: WORKSPACE_A, userId: USER_A };

      const visible = await withWorkspace(
        app,
        context,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM workspaces ORDER BY id`,
      );
      const readB = await withWorkspace(
        app,
        context,
        (tx) =>
          tx.$queryRaw<
            IdRow[]
          >`SELECT id::text AS id FROM workspaces WHERE id = ${WORKSPACE_B}::uuid`,
      );

      expect(ids(visible)).toEqual([WORKSPACE_A]);
      expect(readB).toEqual([]);
      await expect(
        withWorkspace(
          app,
          context,
          (tx) => tx.$executeRaw`UPDATE workspaces SET name = 'x' WHERE id = ${WORKSPACE_B}::uuid`,
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        withWorkspace(
          app,
          context,
          (tx) => tx.$executeRaw`DELETE FROM workspaces WHERE id = ${WORKSPACE_B}::uuid`,
        ),
      ).rejects.toThrow(/permission denied/i);
      const name = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT name AS v FROM workspaces WHERE id = ${WORKSPACE_B}::uuid`,
      );
      expect(name.v).toBe("Test Workspace");
    });

    it("with workspace A's context, s4_app cannot read, update or delete workspace B's memberships", async () => {
      const context = { workspaceId: WORKSPACE_A, userId: USER_A };

      const visible = await withWorkspace(
        app,
        context,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM memberships ORDER BY id`,
      );
      const updated = await withWorkspace(
        app,
        context,
        (tx) =>
          tx.$executeRaw`UPDATE memberships SET role = 'viewer' WHERE workspace_id = ${WORKSPACE_B}::uuid`,
      );
      const deleted = await withWorkspace(
        app,
        context,
        (tx) => tx.$executeRaw`DELETE FROM memberships WHERE workspace_id = ${WORKSPACE_B}::uuid`,
      );

      expect(ids(visible)).toEqual([MEMBERSHIP_A, MEMBERSHIP_D]);
      expect(updated).toBe(0);
      expect(deleted).toBe(0);
      const role = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT role AS v FROM memberships WHERE id = ${MEMBERSHIP_B}::uuid`,
      );
      expect(role.v).toBe("owner");
    });

    it("with workspace A's context, s4_app cannot read, update or delete workspace B's invites", async () => {
      const context = { workspaceId: WORKSPACE_A, userId: USER_A };

      const visible = await withWorkspace(
        app,
        context,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM invites ORDER BY id`,
      );
      const updated = await withWorkspace(
        app,
        context,
        (tx) =>
          tx.$executeRaw`UPDATE invites SET accepted_at = now(), accepted_by = ${USER_A}::uuid WHERE workspace_id = ${WORKSPACE_B}::uuid`,
      );
      const deleted = await withWorkspace(
        app,
        context,
        (tx) => tx.$executeRaw`DELETE FROM invites WHERE workspace_id = ${WORKSPACE_B}::uuid`,
      );

      expect(ids(visible)).toEqual([INVITE_A]);
      expect(updated).toBe(0);
      expect(deleted).toBe(0);
      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT accepted_at::text AS v FROM invites WHERE id = ${INVITE_B}::uuid`,
      );
      expect(row.v).toBeNull();
    });
  });

  describe("no context and user-only context", () => {
    async function countVisible(db: Queryable): Promise<bigint[]> {
      const row = await onlyRow(
        db.$queryRaw<{ workspaces: bigint; memberships: bigint; invites: bigint; keys: bigint }[]>`
          SELECT (SELECT count(*) FROM workspaces) AS workspaces,
                 (SELECT count(*) FROM memberships) AS memberships,
                 (SELECT count(*) FROM invites) AS invites,
                 (SELECT count(*) FROM idempotency_keys) AS keys`,
      );
      return [row.workspaces, row.memberships, row.invites, row.keys];
    }

    it("a fresh s4_app connection without app.workspace_id and app.user_id sees nothing", async () => {
      const fresh = connect(appUrl);

      expect(await countVisible(fresh)).toEqual([0n, 0n, 0n, 0n]);
    });

    it("a reused connection, where the settings are empty strings, sees nothing and does not error", async () => {
      const single = connect(appUrl, { maxConnections: 1 });
      await withWorkspace(single, { workspaceId: WORKSPACE_A, userId: USER_A }, () =>
        Promise.resolve(),
      );

      expect(await countVisible(single)).toEqual([0n, 0n, 0n, 0n]);
    });

    it("with app.user_id only, s4_app sees exactly the user's workspaces and memberships", async () => {
      const workspaces = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM workspaces ORDER BY id`,
      );
      const memberships = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM memberships ORDER BY id`,
      );
      const invites = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM invites`,
      );

      expect(ids(workspaces)).toEqual([WORKSPACE_A]);
      expect(ids(memberships)).toEqual([MEMBERSHIP_A]);
      expect(invites).toEqual([{ n: 0n }]);
    });

    it("with app.user_id of a user who belongs to no workspace, s4_app sees no workspace or membership", async () => {
      const counts = await withUser(app, USER_C, (tx) => countVisible(tx));

      expect(counts.slice(0, 3)).toEqual([0n, 0n, 0n]);
    });
  });

  describe("memberships: inserting", () => {
    for (const role of ["viewer", "approver", "admin"]) {
      it(`s4_app cannot insert a '${role}' membership under tenant context alone`, async () => {
        await expect(
          withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
            insertMembership(tx, rowId(50), WORKSPACE_A, USER_C, role),
          ),
        ).rejects.toThrow(/row-level security/i);
      });
    }

    it("owner_at_creation refuses an owner row when the workspace already has a membership", async () => {
      await expect(
        withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
          insertMembership(tx, rowId(51), WORKSPACE_A, USER_A, "owner"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("owner_at_creation refuses an owner row for another user", async () => {
      await expect(
        withWorkspace(app, { workspaceId: WORKSPACE_FRESH, userId: USER_A }, (tx) =>
          insertMembership(tx, rowId(52), WORKSPACE_FRESH, USER_C, "owner"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("owner_at_creation refuses an owner row for a workspace created by someone else", async () => {
      await expect(
        withWorkspace(app, { workspaceId: WORKSPACE_OF_B_FRESH, userId: USER_A }, (tx) =>
          insertMembership(tx, rowId(53), WORKSPACE_OF_B_FRESH, USER_A, "owner"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("owner_at_creation accepts the creator's owner row on a workspace without members", async () => {
      await withWorkspace(app, { workspaceId: WORKSPACE_FRESH, userId: USER_A }, (tx) =>
        insertMembership(tx, rowId(54), WORKSPACE_FRESH, USER_A, "owner"),
      );

      const row = await onlyRow(
        admin.$queryRaw<TextRow[]>`SELECT role AS v FROM memberships WHERE id = ${rowId(54)}::uuid`,
      );
      expect(row.v).toBe("owner");
    });

    it("a workspace and its owner membership can be created by s4_app in one transaction", async () => {
      const newWorkspace = rowId(60);

      await withWorkspace(app, { workspaceId: newWorkspace, userId: USER_C }, async (tx) => {
        await insertWorkspace(tx, newWorkspace, "created-by-carol", USER_C);
        await insertMembership(tx, rowId(61), newWorkspace, USER_C, "owner");
      });

      const count = await adminCount(
        admin.$queryRaw<
          CountRow[]
        >`SELECT count(*) AS n FROM memberships WHERE workspace_id = ${newWorkspace}::uuid`,
      );
      expect(count).toBe(1n);
    });
  });

  describe("workspaces: inserting, updating, deleting", () => {
    it("workspace_creation refuses a created_by that is not app.user_id", async () => {
      await expect(
        withWorkspace(app, { workspaceId: rowId(62), userId: USER_C }, (tx) =>
          insertWorkspace(tx, rowId(62), "someone-elses", USER_D),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("workspace_creation refuses an id that is not app.workspace_id", async () => {
      await expect(
        withWorkspace(app, { workspaceId: WORKSPACE_B, userId: USER_C }, (tx) =>
          insertWorkspace(tx, rowId(63), "wrong-tenant", USER_C),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("s4_app without any context cannot insert a workspace", async () => {
      await expect(insertWorkspace(app, rowId(64), "no-context", USER_C)).rejects.toThrow(
        /row-level security/i,
      );
    });

    it("s4_app cannot update a workspace, not even its own", async () => {
      await expect(
        withWorkspace(
          app,
          { workspaceId: WORKSPACE_A, userId: USER_A },
          (tx) => tx.$executeRaw`UPDATE workspaces SET name = 'renamed'`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app cannot delete a workspace, not even its own", async () => {
      await expect(
        withWorkspace(
          app,
          { workspaceId: WORKSPACE_A, userId: USER_A },
          (tx) => tx.$executeRaw`DELETE FROM workspaces`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });
  });

  describe("memberships: invite_acceptance", () => {
    const invitee = { userId: USER_C, tokenHashHex: TOKEN_HASH_A };

    it("refuses a membership with a different role than the invite", async () => {
      await expect(
        withInviteToken(app, invitee, (tx) =>
          insertMembership(tx, rowId(70), WORKSPACE_A, USER_C, "admin"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses a membership in a different workspace than the invite", async () => {
      await expect(
        withInviteToken(app, invitee, (tx) =>
          insertMembership(tx, rowId(71), WORKSPACE_B, USER_C, "viewer"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses a membership for an expired invite", async () => {
      await admin.$executeRaw`
        UPDATE invites
        SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day'
        WHERE id = ${INVITE_A}::uuid`;

      await expect(
        withInviteToken(app, invitee, (tx) =>
          insertMembership(tx, rowId(72), WORKSPACE_A, USER_C, "viewer"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses a membership for an invite that was already accepted", async () => {
      await admin.$executeRaw`
        UPDATE invites SET accepted_at = now(), accepted_by = ${USER_C}::uuid WHERE id = ${INVITE_A}::uuid`;

      await expect(
        withInviteToken(app, invitee, (tx) =>
          insertMembership(tx, rowId(73), WORKSPACE_A, USER_C, "viewer"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses a user whose account email differs from the invited email", async () => {
      await expect(
        withInviteToken(app, { userId: USER_D, tokenHashHex: TOKEN_HASH_A }, (tx) =>
          insertMembership(tx, rowId(74), WORKSPACE_A, USER_D, "viewer"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses a membership whose user_id is not app.user_id", async () => {
      await expect(
        withInviteToken(app, invitee, (tx) =>
          insertMembership(tx, rowId(75), WORKSPACE_A, USER_D, "viewer"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses a membership when the token hash matches no invite", async () => {
      await expect(
        withInviteToken(app, { userId: USER_C, tokenHashHex: TOKEN_HASH_UNKNOWN }, (tx) =>
          insertMembership(tx, rowId(76), WORKSPACE_A, USER_C, "viewer"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("accepts the matching membership and then lets the invite be marked accepted, without app.workspace_id", async () => {
      // The membership insert comes first: the policy needs the invite to be still unaccepted.
      const marked = await withInviteToken(app, invitee, async (tx) => {
        await insertMembership(tx, rowId(77), WORKSPACE_A, USER_C, "viewer");
        return markInviteAccepted(tx, USER_C);
      });

      const membership = await onlyRow(
        admin.$queryRaw<TextRow[]>`SELECT role AS v FROM memberships WHERE id = ${rowId(77)}::uuid`,
      );
      const invite = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT accepted_by::text AS v FROM invites WHERE id = ${INVITE_A}::uuid`,
      );
      expect(marked).toBe(1);
      expect(membership.v).toBe("viewer");
      expect(invite.v).toBe(USER_C);
    });
  });

  describe("invites: grants, own_invite and constraints", () => {
    const invitee = { userId: USER_C, tokenHashHex: TOKEN_HASH_A };
    const context = { workspaceId: WORKSPACE_A, userId: USER_A };

    const forbiddenInviteUpdates: [string, (tx: Queryable) => Promise<number>][] = [
      ["role", (tx) => tx.$executeRaw`UPDATE invites SET role = 'admin'`],
      ["email", (tx) => tx.$executeRaw`UPDATE invites SET email = 'other@example.com'::citext`],
      ["token_hash", (tx) => tx.$executeRaw`UPDATE invites SET token_hash = decode('c1c1', 'hex')`],
      [
        "expires_at",
        (tx) => tx.$executeRaw`UPDATE invites SET expires_at = now() + interval '1 day'`,
      ],
    ];

    for (const [column, update] of forbiddenInviteUpdates) {
      it(`s4_app cannot update ${column} of an invite`, async () => {
        await expect(withWorkspace(app, context, update)).rejects.toThrow(/permission denied/i);
      });
    }

    it("s4_app cannot write created_at when inserting an invite", async () => {
      await expect(
        withWorkspace(
          app,
          context,
          (tx) =>
            tx.$executeRaw`
              INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by, created_at)
              VALUES (${rowId(80)}::uuid, ${WORKSPACE_A}::uuid, 'new@example.com'::citext, 'viewer',
                      decode('c2c2', 'hex'), now() + interval '1 day', ${USER_A}::uuid, now())`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app can insert an invite for its own workspace, and the database sets created_at", async () => {
      await withWorkspace(app, context, (tx) =>
        insertInviteAsApp(
          tx,
          rowId(81),
          WORKSPACE_A,
          "new@example.com",
          "approver",
          "c3".repeat(32),
        ),
      );

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT created_at::text AS v FROM invites WHERE id = ${rowId(81)}::uuid`,
      );
      expect(row.v).not.toBeNull();
    });

    it("s4_app cannot insert an invite for another workspace", async () => {
      await expect(
        withWorkspace(app, context, (tx) =>
          insertInviteAsApp(
            tx,
            rowId(82),
            WORKSPACE_B,
            "new@example.com",
            "viewer",
            "c4".repeat(32),
          ),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("own_invite shows only the row whose hash is set", async () => {
      const rows = await withInviteToken(
        app,
        invitee,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM invites`,
      );

      expect(ids(rows)).toEqual([INVITE_A]);
    });

    it("an unknown token hash sees no invite", async () => {
      const rows = await withInviteToken(
        app,
        { userId: USER_C, tokenHashHex: TOKEN_HASH_UNKNOWN },
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM invites`,
      );

      expect(rows).toEqual([]);
    });

    it("own_invite refuses an update that sets accepted_by to another user", async () => {
      await expect(
        withInviteToken(app, invitee, (tx) => markInviteAccepted(tx, USER_D)),
      ).rejects.toThrow(/row-level security/i);
    });

    it("own_invite refuses an update that leaves accepted_at null", async () => {
      await expect(
        withInviteToken(
          app,
          invitee,
          (tx) => tx.$executeRaw`UPDATE invites SET accepted_by = ${USER_C}::uuid`,
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("own_invite lets s4_app mark the invite accepted by app.user_id", async () => {
      const changed = await withInviteToken(app, invitee, (tx) => markInviteAccepted(tx, USER_C));

      expect(changed).toBe(1);
    });

    const createdAt = new Date("2026-01-10T10:00:00.000Z");

    it("expires_at equal to created_at violates ck_invites__expires_at", async () => {
      await expect(
        insertInvite(admin, rowId(83), WORKSPACE_A, "x1@example.com", "viewer", "d1".repeat(32), {
          createdAt,
          expiresAt: createdAt,
        }),
      ).rejects.toThrow(/ck_invites__expires_at/);
    });

    it("expires_at before created_at violates ck_invites__expires_at", async () => {
      await expect(
        insertInvite(admin, rowId(84), WORKSPACE_A, "x2@example.com", "viewer", "d2".repeat(32), {
          createdAt,
          expiresAt: new Date(createdAt.getTime() - DAY_MS),
        }),
      ).rejects.toThrow(/ck_invites__expires_at/);
    });

    it("expires_at more than 7 days and 1 minute after created_at violates ck_invites__expires_at", async () => {
      await expect(
        insertInvite(admin, rowId(85), WORKSPACE_A, "x3@example.com", "viewer", "d3".repeat(32), {
          createdAt,
          expiresAt: new Date(createdAt.getTime() + 7 * DAY_MS + 2 * 60 * 1000),
        }),
      ).rejects.toThrow(/ck_invites__expires_at/);
    });

    it("expires_at exactly 7 days after created_at is accepted", async () => {
      await expect(
        insertInvite(admin, rowId(86), WORKSPACE_A, "x4@example.com", "viewer", "d4".repeat(32), {
          createdAt,
          expiresAt: new Date(createdAt.getTime() + 7 * DAY_MS),
        }),
      ).resolves.toBe(1);
    });

    it("role 'owner' violates ck_invites__role", async () => {
      await expect(
        insertInvite(admin, rowId(87), WORKSPACE_A, "x5@example.com", "owner", "d5".repeat(32)),
      ).rejects.toThrow(/ck_invites__role/);
    });

    it("token_hash is unique", async () => {
      await expect(
        insertInvite(admin, rowId(88), WORKSPACE_A, "x6@example.com", "viewer", TOKEN_HASH_A),
      ).rejects.toThrow(/unique|duplicate/i);
    });
  });

  describe("invites: one open invite per workspace and email", () => {
    it("a second open invite for the same workspace and email fails", async () => {
      await expect(
        insertInvite(admin, rowId(90), WORKSPACE_A, EMAIL_C, "admin", "e1".repeat(32)),
      ).rejects.toThrow(/unique|duplicate/i);
    });

    it("the email comparison ignores letter case", async () => {
      await expect(
        insertInvite(admin, rowId(91), WORKSPACE_A, "CAROL@Example.com", "admin", "e2".repeat(32)),
      ).rejects.toThrow(/unique|duplicate/i);
    });

    it("after the first invite is accepted, a new invite for the same email succeeds", async () => {
      await admin.$executeRaw`
        UPDATE invites SET accepted_at = now(), accepted_by = ${USER_C}::uuid WHERE id = ${INVITE_A}::uuid`;

      await expect(
        insertInvite(admin, rowId(92), WORKSPACE_A, EMAIL_C, "admin", "e3".repeat(32)),
      ).resolves.toBe(1);
    });

    it("the same email can have open invites in two different workspaces", async () => {
      const count = await adminCount(
        admin.$queryRaw<
          CountRow[]
        >`SELECT count(*) AS n FROM invites WHERE email = ${EMAIL_C}::citext AND accepted_at IS NULL`,
      );

      expect(count).toBe(2n);
    });
  });

  interface ProfileRow {
    membership_id: string;
    user_id: string;
    role: string;
    version: number;
    joined_at: Date;
    email: string;
    display_name: string;
  }

  function profilesOf(db: Queryable, workspaceId: string): Promise<ProfileRow[]> {
    return db.$queryRaw<ProfileRow[]>`
      SELECT * FROM workspaces_member_profiles(${workspaceId}::uuid) ORDER BY email`;
  }

  describe("workspaces_member_profiles", () => {
    it("returns the members of the workspace for a member in its own context, with only profile columns", async () => {
      const rows = await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
        profilesOf(tx, WORKSPACE_A),
      );

      expect(rows.map((row) => row.email)).toEqual([EMAIL_A, EMAIL_D]);
      expect(rows.map((row) => row.membership_id)).toEqual([MEMBERSHIP_A, MEMBERSHIP_D]);
      expect(rows.map((row) => row.display_name)).toEqual(["Alice", "Dave"]);
      expect(rows.map((row) => row.role)).toEqual(["owner", "viewer"]);
      const first = rows[0];
      expect(first).toBeDefined();
      expect(Object.keys(first ?? {}).sort()).toEqual([
        "display_name",
        "email",
        "joined_at",
        "membership_id",
        "role",
        "user_id",
        "version",
      ]);
    });

    it("returns nothing when p_workspace_id is not the workspace of the context", async () => {
      const rows = await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
        profilesOf(tx, WORKSPACE_B),
      );

      expect(rows).toEqual([]);
    });

    it("returns nothing for a user who is not a member of the workspace", async () => {
      const rows = await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_C }, (tx) =>
        profilesOf(tx, WORKSPACE_A),
      );

      expect(rows).toEqual([]);
    });

    it("returns nothing without any context", async () => {
      const rows = await profilesOf(app, WORKSPACE_A);

      expect(rows).toEqual([]);
    });

    it("PUBLIC cannot execute it, and s4_app can", async () => {
      const publicGrants = await onlyRow(
        admin.$queryRaw<CountRow[]>`
          SELECT count(*) AS n
          FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
          WHERE p.proname = 'workspaces_member_profiles'
            AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'`,
      );
      const appCanExecute = await onlyRow(
        admin.$queryRaw<TextRow[]>`
          SELECT has_function_privilege('s4_app', p.oid, 'EXECUTE')::text AS v
          FROM pg_proc p
          WHERE p.proname = 'workspaces_member_profiles'`,
      );

      expect(publicGrants.n).toBe(0n);
      expect(appCanExecute.v).toBe("true");
    });
  });

  describe("workspaces_invite_emails_since", () => {
    const since = new Date("2026-01-10T12:00:00.000Z");
    const before = new Date("2026-01-10T11:00:00.000Z");
    const after = new Date("2026-01-10T12:30:00.000Z");

    async function seedOutbox(): Promise<void> {
      await insertOutbox(admin, rowId(100), WORKSPACE_A, "invite", before);
      await insertOutbox(admin, rowId(101), WORKSPACE_A, "invite", after);
      await insertOutbox(admin, rowId(102), WORKSPACE_A, "invite", after);
      await insertOutbox(admin, rowId(103), WORKSPACE_A, "password_reset", after);
      await insertOutbox(admin, rowId(104), WORKSPACE_B, "invite", after);
    }

    function countInviteEmails(db: Queryable, workspaceId: string): Promise<number> {
      return onlyRow(
        db.$queryRaw<
          SmallCountRow[]
        >`SELECT workspaces_invite_emails_since(${workspaceId}::uuid, ${since}::timestamptz) AS n`,
      ).then((row) => row.n);
    }

    it("counts only its own workspace's invite rows since p_since", async () => {
      await seedOutbox();

      const countA = await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
        countInviteEmails(tx, WORKSPACE_A),
      );
      const countB = await withWorkspace(app, { workspaceId: WORKSPACE_B, userId: USER_B }, (tx) =>
        countInviteEmails(tx, WORKSPACE_B),
      );

      expect(countA).toBe(2);
      expect(countB).toBe(1);
    });

    it("raises, instead of returning 0, when there is no workspace context", async () => {
      await seedOutbox();
      const inContext = await withWorkspace(
        app,
        { workspaceId: WORKSPACE_A, userId: USER_A },
        (tx) => countInviteEmails(tx, WORKSPACE_A),
      );

      await expect(countInviteEmails(app, WORKSPACE_A)).rejects.toThrow();
      expect(inContext).toBe(2);
    });

    it("raises, instead of returning 0, when called with another workspace's id", async () => {
      await seedOutbox();
      const inContext = await withWorkspace(
        app,
        { workspaceId: WORKSPACE_A, userId: USER_A },
        (tx) => countInviteEmails(tx, WORKSPACE_A),
      );

      await expect(
        withWorkspace(app, { workspaceId: WORKSPACE_B, userId: USER_B }, (tx) =>
          countInviteEmails(tx, WORKSPACE_A),
        ),
      ).rejects.toThrow();
      expect(inContext).toBe(2);
    });

    it("PUBLIC cannot execute it, and s4_app can", async () => {
      const publicGrants = await onlyRow(
        admin.$queryRaw<CountRow[]>`
          SELECT count(*) AS n
          FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
          WHERE p.proname = 'workspaces_invite_emails_since'
            AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'`,
      );
      const appCanExecute = await onlyRow(
        admin.$queryRaw<TextRow[]>`
          SELECT has_function_privilege('s4_app', p.oid, 'EXECUTE')::text AS v
          FROM pg_proc p
          WHERE p.proname = 'workspaces_invite_emails_since'`,
      );

      expect(publicGrants.n).toBe(0n);
      expect(appCanExecute.v).toBe("true");
    });
  });

  describe("workspaces_count_created_by", () => {
    it("PUBLIC cannot execute it, and s4_app can", async () => {
      const publicGrants = await onlyRow(
        admin.$queryRaw<CountRow[]>`
          SELECT count(*) AS n
          FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
          WHERE p.proname = 'workspaces_count_created_by'
            AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'`,
      );
      const appCanExecute = await onlyRow(
        admin.$queryRaw<TextRow[]>`
          SELECT has_function_privilege('s4_app', p.oid, 'EXECUTE')::text AS v
          FROM pg_proc p
          WHERE p.proname = 'workspaces_count_created_by'`,
      );

      expect(publicGrants.n).toBe(0n);
      expect(appCanExecute.v).toBe("true");
    });

    it("raises, instead of returning 0, when there is no user context", async () => {
      await expect(
        app.$queryRaw`SELECT workspaces_count_created_by(${USER_A}::uuid)`,
      ).rejects.toThrow();
    });
  });

  describe("workspace functions: definer settings", () => {
    for (const name of [
      "workspaces_member_profiles",
      "workspaces_invite_emails_since",
      "workspaces_count_created_by",
    ]) {
      it(`${name} is SECURITY DEFINER, owned by s4_migrator, with a pinned search_path`, async () => {
        const row = await onlyRow(
          admin.$queryRaw<{ definer: boolean; owner: string; config: string | null }[]>`
            SELECT p.prosecdef AS definer,
                   r.rolname::text AS owner,
                   array_to_string(p.proconfig, ',') AS config
            FROM pg_proc p
            JOIN pg_roles r ON r.oid = p.proowner
            WHERE p.proname = ${name}`,
        );

        expect(row).toEqual({
          definer: true,
          owner: "s4_migrator",
          config: "search_path=pg_catalog, public, pg_temp",
        });
      });
    }
  });

  describe("email_outbox: invite emails from s4_app", () => {
    const context = { workspaceId: WORKSPACE_A, userId: USER_A };

    it("s4_app can queue an 'invite' email for the workspace of its context", async () => {
      await withWorkspace(app, context, (tx) =>
        insertOutbox(tx, rowId(110), WORKSPACE_A, "invite"),
      );

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT template AS v FROM email_outbox WHERE id = ${rowId(110)}::uuid`,
      );
      expect(row.v).toBe("invite");
    });

    it("refuses an 'invite' email for another workspace than app.workspace_id", async () => {
      await expect(
        withWorkspace(app, context, (tx) => insertOutbox(tx, rowId(111), WORKSPACE_B, "invite")),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses an 'invite' email without app.workspace_id", async () => {
      await expect(
        withUser(app, USER_A, (tx) => insertOutbox(tx, rowId(112), WORKSPACE_A, "invite")),
      ).rejects.toThrow(/row-level security/i);
    });

    for (const template of ["password_reset", "signup_continue", "signup_existing_account"]) {
      it(`refuses a '${template}' email that carries a workspace_id`, async () => {
        await expect(
          withWorkspace(app, context, (tx) => insertOutbox(tx, rowId(113), WORKSPACE_A, template)),
        ).rejects.toThrow(/row-level security/i);
      });
    }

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

    it("a foreign key rejects an email_outbox row whose workspace does not exist", async () => {
      await expect(insertOutbox(admin, rowId(114), rowId(999), "invite")).rejects.toThrow(
        /fk_email_outbox__workspace_id|foreign key/i,
      );
    });
  });

  describe("idempotency_keys", () => {
    const keyId = rowId(120);

    it("a user sees only their own keys", async () => {
      const rows = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM idempotency_keys`,
      );

      expect(ids(rows)).toEqual([KEY_A]);
    });

    it("a user cannot update another user's key", async () => {
      const changed = await withUser(
        app,
        USER_A,
        (tx) =>
          tx.$executeRaw`UPDATE idempotency_keys SET result = '{"x":1}'::jsonb WHERE id = ${KEY_B}::uuid`,
      );

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT result::text AS v FROM idempotency_keys WHERE id = ${KEY_B}::uuid`,
      );
      expect(changed).toBe(0);
      expect(row.v).toBeNull();
    });

    it("a user can set the result of their own key", async () => {
      const changed = await withUser(
        app,
        USER_A,
        (tx) =>
          tx.$executeRaw`UPDATE idempotency_keys SET result = '{"x":1}'::jsonb WHERE id = ${KEY_A}::uuid`,
      );

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT result::text AS v FROM idempotency_keys WHERE id = ${KEY_A}::uuid`,
      );
      expect(changed).toBe(1);
      expect(row.v).toContain('"x"');
    });

    it("a user cannot insert a key for another user", async () => {
      await expect(withUser(app, USER_A, (tx) => insertKey(tx, keyId, USER_B))).rejects.toThrow(
        /row-level security/i,
      );
    });

    it("a user can insert a key for themselves", async () => {
      await expect(withUser(app, USER_A, (tx) => insertKey(tx, keyId, USER_A))).resolves.toBe(1);
    });

    it("s4_app cannot delete keys, not even its own", async () => {
      await expect(
        withUser(app, USER_A, (tx) => tx.$executeRaw`DELETE FROM idempotency_keys`),
      ).rejects.toThrow(/permission denied/i);
    });

    const forbiddenKeyUpdates: [string, (tx: Queryable) => Promise<number>][] = [
      ["scope", (tx) => tx.$executeRaw`UPDATE idempotency_keys SET scope = 'other'`],
      ["key", (tx) => tx.$executeRaw`UPDATE idempotency_keys SET key = 'other'`],
      [
        "request_hash",
        (tx) =>
          tx.$executeRaw`UPDATE idempotency_keys SET request_hash = decode(repeat('cd', 32), 'hex')`,
      ],
      [
        "expires_at",
        (tx) => tx.$executeRaw`UPDATE idempotency_keys SET expires_at = now() + interval '1 hour'`,
      ],
      ["user_id", (tx) => tx.$executeRaw`UPDATE idempotency_keys SET user_id = ${USER_B}::uuid`],
    ];

    for (const [column, update] of forbiddenKeyUpdates) {
      it(`s4_app cannot update ${column}`, async () => {
        await expect(withUser(app, USER_A, update)).rejects.toThrow(/permission denied/i);
      });
    }

    it("a second key with the same user, scope and key is refused", async () => {
      await expect(insertKey(admin, keyId, USER_A, { key: `key-${KEY_A}` })).rejects.toThrow(
        /unique|duplicate/i,
      );
    });

    it("the same key in another scope or for another user is accepted", async () => {
      await expect(
        insertKey(admin, keyId, USER_A, { key: `key-${KEY_A}`, scope: "POST /other" }),
      ).resolves.toBe(1);
      await expect(insertKey(admin, rowId(121), USER_B, { key: `key-${KEY_A}` })).resolves.toBe(1);
    });

    for (const [label, key] of [
      ["empty", ""],
      ["longer than 255 characters", "a".repeat(256)],
      ["containing a control character", "a\u0001b"],
      ["containing a non-ASCII character", "café"],
    ] as const) {
      it(`a key that is ${label} violates the key check`, async () => {
        await expect(insertKey(admin, keyId, USER_A, { key })).rejects.toThrow(/check constraint/i);
      });
    }

    it("a key of exactly 255 printable characters is accepted", async () => {
      await expect(insertKey(admin, keyId, USER_A, { key: "a".repeat(255) })).resolves.toBe(1);
    });

    for (const hashLength of [0, 31, 33]) {
      it(`a request_hash of ${String(hashLength)} bytes violates the length check`, async () => {
        await expect(
          insertKey(admin, keyId, USER_A, { requestHashHex: "ab".repeat(hashLength) }),
        ).rejects.toThrow(/check constraint/i);
      });
    }

    it("an expires_at more than 24 hours and 1 minute after created_at violates the check", async () => {
      await expect(
        insertKey(admin, keyId, USER_A, { expiresAt: hoursFromNow(25) }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("deleting a user deletes their keys", async () => {
      await admin.$executeRaw`TRUNCATE memberships, invites, email_outbox`;
      await admin.$executeRaw`DELETE FROM workspaces WHERE created_by = ${USER_B}::uuid`;
      await admin.$executeRaw`DELETE FROM users WHERE id = ${USER_B}::uuid`;

      const count = await adminCount(
        admin.$queryRaw<
          CountRow[]
        >`SELECT count(*) AS n FROM idempotency_keys WHERE user_id = ${USER_B}::uuid`,
      );
      expect(count).toBe(0n);
    });
  });

  describe("outbox_events", () => {
    const context = { workspaceId: WORKSPACE_A, userId: USER_A };
    const invitee = { userId: USER_C, tokenHashHex: TOKEN_HASH_A };

    it("s4_app can insert an event for the workspace of its context", async () => {
      await withWorkspace(app, context, (tx) =>
        insertEvent(tx, rowId(130), WORKSPACE_A, "membership.invited"),
      );

      const count = await adminCount(
        admin.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM outbox_events`,
      );
      expect(count).toBe(1n);
    });

    it("s4_app cannot insert an event for another workspace", async () => {
      await expect(
        withWorkspace(app, context, (tx) =>
          insertEvent(tx, rowId(131), WORKSPACE_B, "membership.invited"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("s4_app cannot SELECT, UPDATE or DELETE outbox events", async () => {
      await withWorkspace(app, context, (tx) =>
        insertEvent(tx, rowId(132), WORKSPACE_A, "membership.invited"),
      );

      await expect(
        withWorkspace(
          app,
          context,
          (tx) => tx.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM outbox_events`,
        ),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        withWorkspace(app, context, (tx) => tx.$executeRaw`UPDATE outbox_events SET attempts = 5`),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        withWorkspace(app, context, (tx) => tx.$executeRaw`DELETE FROM outbox_events`),
      ).rejects.toThrow(/permission denied/i);
    });

    it("invite_acceptance_event refuses a 'membership.added' event before the invite is accepted", async () => {
      await expect(
        withInviteToken(app, invitee, (tx) =>
          insertEvent(tx, rowId(133), WORKSPACE_A, "membership.added"),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("invite_acceptance_event accepts a 'membership.added' event once the invite is accepted by app.user_id in the same transaction", async () => {
      await withInviteToken(app, invitee, async (tx) => {
        await markInviteAccepted(tx, USER_C);
        await insertEvent(tx, rowId(134), WORKSPACE_A, "membership.added");
      });

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT event_type AS v FROM outbox_events WHERE id = ${rowId(134)}::uuid`,
      );
      expect(row.v).toBe("membership.added");
    });

    it("invite_acceptance_event refuses another event_type for the accepted invite", async () => {
      await expect(
        withInviteToken(app, invitee, async (tx) => {
          await markInviteAccepted(tx, USER_C);
          await insertEvent(tx, rowId(135), WORKSPACE_A, "membership.removed");
        }),
      ).rejects.toThrow(/row-level security/i);
    });

    it("invite_acceptance_event refuses an event for another workspace than the invite's", async () => {
      await expect(
        withInviteToken(app, invitee, async (tx) => {
          await markInviteAccepted(tx, USER_C);
          await insertEvent(tx, rowId(136), WORKSPACE_B, "membership.added");
        }),
      ).rejects.toThrow(/row-level security/i);
    });
  });

  describe("invite_workspace", () => {
    const holder = { userId: USER_C, tokenHashHex: TOKEN_HASH_A };

    it("with only app.user_id and app.invite_token_hash, s4_app reads exactly the invite's workspace", async () => {
      const rows = await withInviteToken(
        app,
        holder,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM workspaces ORDER BY id`,
      );

      expect(ids(rows)).toEqual([WORKSPACE_A]);
    });

    it("shows the other workspace for the other invite's hash, and never both", async () => {
      const rows = await withInviteToken(
        app,
        { userId: USER_C, tokenHashHex: TOKEN_HASH_B },
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM workspaces ORDER BY id`,
      );

      expect(ids(rows)).toEqual([WORKSPACE_B]);
    });

    it("shows no workspace when the hash matches no invite", async () => {
      const rows = await withInviteToken(
        app,
        { userId: USER_C, tokenHashHex: TOKEN_HASH_UNKNOWN },
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM workspaces`,
      );

      expect(rows).toEqual([]);
    });

    it("shows no workspace with only app.user_id set", async () => {
      const rows = await withUser(
        app,
        USER_C,
        (tx) => tx.$queryRaw<IdRow[]>`SELECT id::text AS id FROM workspaces`,
      );

      expect(rows).toEqual([]);
    });

    it("does not let the invite holder update or delete the workspace", async () => {
      await expect(
        withInviteToken(
          app,
          holder,
          (tx) => tx.$executeRaw`UPDATE workspaces SET name = 'x' WHERE id = ${WORKSPACE_A}::uuid`,
        ),
      ).rejects.toThrow(/permission denied|row-level security/i);
      await expect(
        withInviteToken(app, holder, (tx) => tx.$executeRaw`DELETE FROM workspaces`),
      ).rejects.toThrow(/permission denied/i);
      const name = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT name AS v FROM workspaces WHERE id = ${WORKSPACE_A}::uuid`,
      );
      expect(name.v).toBe("Test Workspace");
    });
  });

  describe("table privileges of s4_app", () => {
    it("has no TRUNCATE on any of the workspace tables", async () => {
      const row = await onlyRow(
        admin.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n
          FROM unnest(ARRAY['workspaces', 'memberships', 'invites', 'idempotency_keys', 'outbox_events', 'email_outbox']) AS t(name)
          WHERE has_table_privilege('s4_app', t.name, 'TRUNCATE')`,
      );

      expect(row.n).toBe(0n);
    });

    it("has no table-wide UPDATE or DELETE on workspaces, and no SELECT on outbox_events", async () => {
      const row = await onlyRow(
        admin.$queryRaw<{ update: boolean; delete: boolean; select: boolean }[]>`
          SELECT has_table_privilege('s4_app', 'workspaces', 'UPDATE') AS "update",
                 has_table_privilege('s4_app', 'workspaces', 'DELETE') AS "delete",
                 has_table_privilege('s4_app', 'outbox_events', 'SELECT') AS "select"`,
      );

      expect(row).toEqual({ update: false, delete: false, select: false });
    });
  });

  describe("workspaces: constraints", () => {
    for (const [label, slug] of [
      ["too short", "ab"],
      ["too long", "a".repeat(41)],
      ["in upper case", "Workspace"],
      ["with an underscore", "work_space"],
    ] as const) {
      it(`a slug ${label} violates ck_workspaces__slug`, async () => {
        await expect(insertWorkspace(admin, rowId(140), slug, USER_A)).rejects.toThrow(
          /ck_workspaces__slug/,
        );
      });
    }

    it("an empty name violates ck_workspaces__name_length", async () => {
      await expect(
        insertWorkspace(admin, rowId(141), "empty-name", USER_A, { name: "" }),
      ).rejects.toThrow(/ck_workspaces__name_length/);
    });

    it("a name longer than 100 characters violates ck_workspaces__name_length", async () => {
      await expect(
        insertWorkspace(admin, rowId(142), "long-name", USER_A, { name: "n".repeat(101) }),
      ).rejects.toThrow(/ck_workspaces__name_length/);
    });

    it("an unknown status violates a check constraint", async () => {
      await expect(
        insertWorkspace(admin, rowId(143), "bad-status", USER_A, { status: "deleted" }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("a duplicate slug is refused", async () => {
      await expect(insertWorkspace(admin, rowId(144), "workspace-a", USER_A)).rejects.toThrow(
        /unique|duplicate/i,
      );
    });

    it("a slug of 3 to 40 lower-case letters, digits and hyphens is accepted", async () => {
      await expect(insertWorkspace(admin, rowId(145), "a-1", USER_A)).resolves.toBe(1);
      await expect(insertWorkspace(admin, rowId(146), "a".repeat(40), USER_A)).resolves.toBe(1);
    });

    it("applies the documented defaults", async () => {
      await insertWorkspace(admin, rowId(147), "defaults", USER_A);

      const row = await onlyRow(
        admin.$queryRaw<
          {
            timeZone: string;
            configVersion: bigint;
            writeMode: string;
            readMode: string;
            retention: string;
            restore: boolean;
            budget: bigint | null;
            policy: string | null;
          }[]
        >`
          SELECT time_zone AS "timeZone", config_version AS "configVersion",
                 fail_mode_write_tools AS "writeMode", fail_mode_read_tools AS "readMode",
                 audit_retention_class AS retention, restore_llm_replies AS restore,
                 daily_budget_micros AS budget, active_policy_version_id::text AS policy
          FROM workspaces WHERE id = ${rowId(147)}::uuid`,
      );
      expect(row).toEqual({
        timeZone: "UTC",
        configVersion: 0n,
        writeMode: "closed",
        readMode: "open",
        retention: "1y",
        restore: true,
        budget: null,
        policy: null,
      });
    });

    it("a membership with role 'superuser' violates ck_memberships__role", async () => {
      await expect(
        insertMembership(admin, rowId(148), WORKSPACE_FRESH, USER_C, "superuser"),
      ).rejects.toThrow(/ck_memberships__role/);
    });

    it("a second membership for the same workspace and user is refused", async () => {
      await expect(
        insertMembership(admin, rowId(149), WORKSPACE_A, USER_A, "viewer"),
      ).rejects.toThrow(/uq_memberships__workspace_id__user_id|unique|duplicate/i);
    });
  });

  describe("workspaces: row lock", () => {
    const context = { workspaceId: WORKSPACE_A, userId: USER_A };

    it("s4_app can SELECT … FOR UPDATE its own workspace row", async () => {
      const rows = await withWorkspace(
        app,
        context,
        (tx) =>
          tx.$queryRaw<
            IdRow[]
          >`SELECT id::text AS id FROM workspaces WHERE id = ${WORKSPACE_A}::uuid FOR UPDATE`,
      );

      expect(ids(rows)).toEqual([WORKSPACE_A]);
    });

    it("SELECT … FOR UPDATE of another workspace's row finds nothing", async () => {
      const rows = await withWorkspace(
        app,
        context,
        (tx) =>
          tx.$queryRaw<
            IdRow[]
          >`SELECT id::text AS id FROM workspaces WHERE id = ${WORKSPACE_B}::uuid FOR UPDATE`,
      );

      expect(rows).toEqual([]);
    });

    it("s4_app can update updated_at of its own workspace", async () => {
      const changed = await withWorkspace(
        app,
        context,
        (tx) =>
          tx.$executeRaw`UPDATE workspaces SET updated_at = now() WHERE id = ${WORKSPACE_A}::uuid`,
      );

      expect(changed).toBe(1);
    });

    it("updating updated_at of workspace B under workspace A's context affects no row", async () => {
      const changed = await withWorkspace(
        app,
        context,
        (tx) =>
          tx.$executeRaw`UPDATE workspaces SET updated_at = now() WHERE id = ${WORKSPACE_B}::uuid`,
      );

      expect(changed).toBe(0);
    });

    for (const [column, update] of [
      ["status", (tx: Queryable) => tx.$executeRaw`UPDATE workspaces SET status = 'archived'`],
      [
        "config_version",
        (tx: Queryable) => tx.$executeRaw`UPDATE workspaces SET config_version = 5`,
      ],
    ] as const) {
      it(`s4_app still cannot update ${column}`, async () => {
        await expect(withWorkspace(app, context, update)).rejects.toThrow(/permission denied/i);
      });
    }
  });
});
