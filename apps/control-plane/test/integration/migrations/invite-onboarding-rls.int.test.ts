import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser, withWorkspace } from "../../../src/shared/infrastructure/prisma/rls-context.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

const ALICE = rowId(1);
const BOB = rowId(2);
const CAROL = rowId(3);
const DAVE = rowId(4);
const ERIN = rowId(5);
const FRANK = rowId(6);
const GINA = rowId(7);
const HEIDI = rowId(8);

const EMAILS: Record<string, string> = {
  [ALICE]: "alice@example.com",
  [BOB]: "bob@example.com",
  [CAROL]: "carol@example.com",
  [DAVE]: "dave@example.com",
  [ERIN]: "erin@example.com",
  [FRANK]: "frank@example.com",
  [GINA]: "gina@example.com",
  [HEIDI]: "heidi@example.com",
};

const NAMES: Record<string, string> = {
  [ALICE]: "Alice",
  [BOB]: "Bob",
  [CAROL]: "Carol",
  [DAVE]: "Dave",
  [ERIN]: "Erin",
  [FRANK]: "Frank",
  [GINA]: "Gina",
  [HEIDI]: "Heidi",
};

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

interface CountRow {
  n: bigint;
}

interface TextRow {
  v: string | null;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

async function onlyRow<T>(rows: Promise<T[]>): Promise<T> {
  const row = (await rows)[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row;
}

function insertUser(db: Queryable, id: string): Promise<number> {
  const email = EMAILS[id] ?? "";
  const name = NAMES[id] ?? "";
  return db.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${id}::uuid, ${email}::citext, ${name}, 'stamp', now(), now(), 1)`;
}

function insertWorkspace(
  db: Queryable,
  id: string,
  slug: string,
  name: string,
  status = "active",
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, ${name}, ${status}, ${ALICE}::uuid, now())`;
}

function insertMembership(
  db: Queryable,
  id: string,
  workspaceId: string,
  userId: string,
  role: string,
  invitedBy: string | null = null,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO memberships (id, workspace_id, user_id, role, invited_by, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${userId}::uuid, ${role}, ${invitedBy}::uuid, now())`;
}

interface InviteOptions {
  createdBy?: string | null;
  createdAt?: Date;
  expiresAt?: Date;
  acceptedBy?: string;
}

function insertInvite(
  db: Queryable,
  id: string,
  workspaceId: string,
  email: string,
  role: string,
  hashHex: string,
  options: InviteOptions = {},
): Promise<number> {
  const createdBy = options.createdBy === undefined ? ALICE : options.createdBy;
  const createdAt = options.createdAt ?? new Date();
  const expiresAt = options.expiresAt ?? new Date(createdAt.getTime() + 3 * DAY_MS);
  const acceptedBy = options.acceptedBy ?? null;
  return db.$executeRaw`
    INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by,
                         created_at, accepted_at, accepted_by)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${email}::citext, ${role}, decode(${hashHex}, 'hex'),
            ${expiresAt}::timestamptz, ${createdBy}::uuid, ${createdAt}::timestamptz,
            CASE WHEN ${acceptedBy}::uuid IS NULL THEN NULL ELSE now() END, ${acceptedBy}::uuid)`;
}

function hashOf(n: number): string {
  return n.toString(16).padStart(2, "0").repeat(32);
}

async function publicExecuteGrants(admin: Queryable, name: string): Promise<bigint> {
  const row = await onlyRow(
    admin.$queryRaw<CountRow[]>`
      SELECT count(*) AS n
      FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
      WHERE p.proname = ${name}
        AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'`,
  );
  return row.n;
}

async function appCanExecute(admin: Queryable, name: string): Promise<string | null> {
  const row = await onlyRow(
    admin.$queryRaw<TextRow[]>`
      SELECT has_function_privilege('s4_app', p.oid, 'EXECUTE')::text AS v
      FROM pg_proc p
      WHERE p.proname = ${name}`,
  );
  return row.v;
}

const NO_USER_ERROR = /42501|insufficient/i;

describe("invite onboarding migration: functions, member profiles and definer_lookup", () => {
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

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces, outbox_events CASCADE`;
    for (const id of [ALICE, BOB, CAROL, DAVE, ERIN, FRANK, GINA, HEIDI]) {
      await insertUser(admin, id);
    }
  });

  describe("workspaces_my_open_invites", () => {
    interface OpenInviteRow {
      invite_id: string;
      workspace_name: string;
      inviter_display_name: string | null;
      role: string;
      expires_at: Date;
    }

    function openInvites(db: Queryable): Promise<OpenInviteRow[]> {
      return db.$queryRaw<OpenInviteRow[]>`SELECT * FROM workspaces_my_open_invites()`;
    }

    it("workspaces_my_open_invites raises without app.user_id and cannot be executed by PUBLIC", async () => {
      const single = connect(appUrl, { maxConnections: 1 });
      await withUser(single, CAROL, () => Promise.resolve());

      await expect(openInvites(app)).rejects.toThrow(NO_USER_ERROR);
      // A reused connection holds an empty string, which must raise too.
      await expect(openInvites(single)).rejects.toThrow(NO_USER_ERROR);
      expect(await publicExecuteGrants(admin, "workspaces_my_open_invites")).toBe(0n);
      expect(await appCanExecute(admin, "workspaces_my_open_invites")).toBe("true");
      const definer = await onlyRow(
        admin.$queryRaw<{ definer: boolean; owner: string; config: string | null }[]>`
          SELECT p.prosecdef AS definer,
                 r.rolname::text AS owner,
                 array_to_string(p.proconfig, ',') AS config
          FROM pg_proc p
          JOIN pg_roles r ON r.oid = p.proowner
          WHERE p.proname = 'workspaces_my_open_invites'`,
      );
      expect(definer).toEqual({
        definer: true,
        owner: "s4_migrator",
        config: "search_path=pg_catalog, public, pg_temp",
      });
    });

    it("workspaces_my_open_invites returns only the caller's email's open, unexpired invites of active workspaces, with no token_hash or email column", async () => {
      const twoDaysAgo = new Date(Date.now() - 2 * DAY_MS);
      const yesterday = new Date(Date.now() - DAY_MS);
      const workspaceIds = [10, 11, 12, 13, 14, 15, 16, 17, 18].map(rowId);
      const [
        wOpen,
        wInviterGone,
        wAccepted,
        wExpired,
        wSuspended,
        wArchived,
        wOther,
        wNoName,
        wLast,
      ] = workspaceIds as [string, string, string, string, string, string, string, string, string];
      await insertWorkspace(admin, wOpen, "ws-open", "Open Workspace");
      await insertWorkspace(admin, wInviterGone, "ws-gone", "Inviter Gone Workspace");
      await insertWorkspace(admin, wAccepted, "ws-accepted", "Accepted Workspace");
      await insertWorkspace(admin, wExpired, "ws-expired", "Expired Workspace");
      await insertWorkspace(admin, wSuspended, "ws-suspended", "Suspended Workspace", "suspended");
      await insertWorkspace(admin, wArchived, "ws-archived", "Archived Workspace", "archived");
      await insertWorkspace(admin, wOther, "ws-other", "Other Workspace");
      await insertWorkspace(admin, wNoName, "ws-no-name", "Creator Null Workspace");
      await insertWorkspace(admin, wLast, "ws-last", "Last Workspace");

      // The inviter is named only while a member of the invite's workspace.
      await insertMembership(admin, rowId(60), wOpen, ALICE, "owner");
      // Mixed-case email must still match the caller's lower-case account email.
      await insertInvite(admin, rowId(100), wOpen, "CAROL@Example.com", "viewer", hashOf(1));
      await insertInvite(admin, rowId(101), wInviterGone, "carol@example.com", "admin", hashOf(2), {
        createdBy: ERIN,
      });
      await insertInvite(admin, rowId(102), wAccepted, "carol@example.com", "viewer", hashOf(3), {
        acceptedBy: CAROL,
      });
      await insertInvite(admin, rowId(103), wExpired, "carol@example.com", "viewer", hashOf(4), {
        createdAt: twoDaysAgo,
        expiresAt: yesterday,
      });
      await insertInvite(admin, rowId(104), wSuspended, "carol@example.com", "viewer", hashOf(5));
      await insertInvite(admin, rowId(105), wArchived, "carol@example.com", "viewer", hashOf(6));
      await insertInvite(admin, rowId(106), wOther, "dave@example.com", "viewer", hashOf(7));
      await insertInvite(admin, rowId(107), wNoName, "carol@example.com", "approver", hashOf(8), {
        createdBy: null,
      });
      await insertInvite(admin, rowId(108), wLast, "carol@example.com", "viewer", hashOf(9), {
        acceptedBy: DAVE,
      });
      // Security: the inviter's user row is deleted, so the name must come back null.
      await admin.$executeRaw`DELETE FROM users WHERE id = ${ERIN}::uuid`;

      const rows = await withUser(app, CAROL, (tx) => openInvites(tx));

      expect(rows.map((row) => row.invite_id)).toEqual([rowId(100), rowId(101), rowId(107)]);
      expect(rows.map((row) => row.workspace_name)).toEqual([
        "Open Workspace",
        "Inviter Gone Workspace",
        "Creator Null Workspace",
      ]);
      expect(rows.map((row) => row.inviter_display_name)).toEqual(["Alice", null, null]);
      expect(rows.map((row) => row.role)).toEqual(["viewer", "admin", "approver"]);
      expect(rows.every((row) => row.expires_at instanceof Date)).toBe(true);
      expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
        "expires_at",
        "invite_id",
        "inviter_display_name",
        "role",
        "workspace_name",
      ]);
    });

    it("user A never sees user B's invites, across workspaces", async () => {
      const wOne = rowId(20);
      const wTwo = rowId(21);
      const wThree = rowId(22);
      await insertWorkspace(admin, wOne, "ws-one", "Workspace One");
      await insertWorkspace(admin, wTwo, "ws-two", "Workspace Two");
      await insertWorkspace(admin, wThree, "ws-three", "Workspace Three");
      await insertInvite(admin, rowId(110), wOne, "dave@example.com", "viewer", hashOf(11));
      await insertInvite(admin, rowId(111), wTwo, "dave@example.com", "viewer", hashOf(12));
      await insertInvite(admin, rowId(112), wTwo, "erin@example.com", "viewer", hashOf(13));
      await insertInvite(admin, rowId(113), wThree, "erin@example.com", "admin", hashOf(14));

      const forDave = await withUser(app, DAVE, (tx) => openInvites(tx));
      const forErin = await withUser(app, ERIN, (tx) => openInvites(tx));
      const forCarol = await withUser(app, CAROL, (tx) => openInvites(tx));

      expect(forDave.map((row) => row.invite_id)).toEqual([rowId(110), rowId(111)]);
      expect(forErin.map((row) => row.invite_id)).toEqual([rowId(112), rowId(113)]);
      expect(forCarol).toEqual([]);
    });
  });

  describe("workspaces_my_invite_token_hash", () => {
    const wOne = rowId(30);
    const wTwo = rowId(31);
    const wThree = rowId(32);
    const wFour = rowId(33);
    const wFive = rowId(34);

    function tokenHashHex(db: Queryable, inviteId: string): Promise<string | null> {
      return onlyRow(
        db.$queryRaw<TextRow[]>`
          SELECT encode(workspaces_my_invite_token_hash(${inviteId}::uuid), 'hex') AS v`,
      ).then((row) => row.v);
    }

    it("workspaces_my_invite_token_hash returns NULL for another email's invite, an unknown id and an invite accepted by someone else; raises without app.user_id", async () => {
      await insertWorkspace(admin, wOne, "ws-t-one", "One");
      await insertWorkspace(admin, wTwo, "ws-t-two", "Two");
      await insertWorkspace(admin, wThree, "ws-t-three", "Three");
      await insertWorkspace(admin, wFour, "ws-t-four", "Four");
      await insertWorkspace(admin, wFive, "ws-t-five", "Five");
      await insertInvite(admin, rowId(120), wOne, "CAROL@Example.com", "viewer", hashOf(21));
      await insertInvite(admin, rowId(121), wTwo, "carol@example.com", "viewer", hashOf(22), {
        acceptedBy: CAROL,
      });
      await insertInvite(admin, rowId(122), wThree, "dave@example.com", "viewer", hashOf(23));
      await insertInvite(admin, rowId(123), wFour, "carol@example.com", "viewer", hashOf(24), {
        acceptedBy: DAVE,
      });
      await insertInvite(admin, rowId(124), wFive, "carol@example.com", "viewer", hashOf(25), {
        createdAt: new Date(Date.now() - 2 * DAY_MS),
        expiresAt: new Date(Date.now() - DAY_MS),
      });

      const asCarol = await withUser(app, CAROL, async (tx) => ({
        open: await tokenHashHex(tx, rowId(120)),
        acceptedByCaller: await tokenHashHex(tx, rowId(121)),
        otherEmail: await tokenHashHex(tx, rowId(122)),
        acceptedBySomeoneElse: await tokenHashHex(tx, rowId(123)),
        expiredButOpen: await tokenHashHex(tx, rowId(124)),
        unknown: await tokenHashHex(tx, rowId(999)),
      }));

      expect(asCarol).toEqual({
        open: hashOf(21),
        acceptedByCaller: hashOf(22),
        otherEmail: null,
        acceptedBySomeoneElse: null,
        expiredButOpen: hashOf(25),
        unknown: null,
      });
      await expect(tokenHashHex(app, rowId(120))).rejects.toThrow(NO_USER_ERROR);
      expect(await publicExecuteGrants(admin, "workspaces_my_invite_token_hash")).toBe(0n);
      expect(await appCanExecute(admin, "workspaces_my_invite_token_hash")).toBe("true");
    });
  });

  describe("workspaces_member_profiles", () => {
    interface ProfileRow {
      membership_id: string;
      user_id: string;
      role: string;
      version: number;
      joined_at: Date;
      email: string;
      display_name: string;
      invited_by: string | null;
      inviter_display_name: string | null;
    }

    const wMain = rowId(40);
    const wElse = rowId(41);

    function profilesOf(db: Queryable, workspaceId: string): Promise<ProfileRow[]> {
      return db.$queryRaw<ProfileRow[]>`
        SELECT * FROM workspaces_member_profiles(${workspaceId}::uuid) ORDER BY email`;
    }

    async function seedMembers(): Promise<void> {
      await insertWorkspace(admin, wMain, "ws-main", "Main");
      await insertWorkspace(admin, wElse, "ws-else", "Else");
      await insertMembership(admin, rowId(200), wMain, ALICE, "owner");
      await insertMembership(admin, rowId(201), wMain, DAVE, "viewer", ALICE);
      // Frank invited Erin, then left: invited_by stays, the name must not.
      await insertMembership(admin, rowId(202), wMain, FRANK, "admin", ALICE);
      await insertMembership(admin, rowId(203), wMain, ERIN, "viewer", FRANK);
      await admin.$executeRaw`DELETE FROM memberships WHERE id = ${rowId(202)}::uuid`;
      // Bob is a member of another workspace only, so his name must stay hidden here.
      await insertMembership(admin, rowId(204), wElse, BOB, "owner");
      await insertMembership(admin, rowId(205), wMain, GINA, "viewer", BOB);
    }

    it("workspaces_member_profiles names an inviter only while they are a member of the same workspace, and still returns rows only to a member in that workspace's context", async () => {
      await seedMembers();

      const rows = await withWorkspace(app, { workspaceId: wMain, userId: ALICE }, (tx) =>
        profilesOf(tx, wMain),
      );

      expect(rows.map((row) => row.email)).toEqual([
        "alice@example.com",
        "dave@example.com",
        "erin@example.com",
        "gina@example.com",
      ]);
      expect(rows.map((row) => row.invited_by)).toEqual([null, ALICE, FRANK, BOB]);
      expect(rows.map((row) => row.inviter_display_name)).toEqual([null, "Alice", null, null]);
      expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
        "display_name",
        "email",
        "invited_by",
        "inviter_display_name",
        "joined_at",
        "membership_id",
        "role",
        "user_id",
        "version",
      ]);

      const wrongWorkspace = await withWorkspace(app, { workspaceId: wMain, userId: ALICE }, (tx) =>
        profilesOf(tx, wElse),
      );
      const nonMember = await withWorkspace(app, { workspaceId: wMain, userId: CAROL }, (tx) =>
        profilesOf(tx, wMain),
      );
      const noContext = await profilesOf(app, wMain);
      expect(wrongWorkspace).toEqual([]);
      expect(nonMember).toEqual([]);
      expect(noContext).toEqual([]);
    });
  });

  describe("definer_lookup policies", () => {
    it("the definer_lookup policies give s4_app nothing on invites and workspaces", async () => {
      await insertWorkspace(admin, rowId(50), "ws-policy", "Policy");
      await insertMembership(admin, rowId(210), rowId(50), CAROL, "viewer");
      await insertInvite(admin, rowId(220), rowId(50), "dave@example.com", "viewer", hashOf(31));

      const policies = await admin.$queryRaw<
        { tablename: string; roles: string; cmd: string; qual: string | null }[]
      >`
        SELECT tablename::text AS tablename, array_to_string(roles, ',') AS roles, cmd,
               qual
        FROM pg_policies
        WHERE policyname = 'definer_lookup' AND tablename IN ('invites', 'workspaces')
        ORDER BY tablename`;
      const fresh = connect(appUrl);
      const counts = await onlyRow(
        fresh.$queryRaw<{ invites: bigint; workspaces: bigint }[]>`
          SELECT (SELECT count(*) FROM invites) AS invites,
                 (SELECT count(*) FROM workspaces) AS workspaces`,
      );
      const withOnlyUser = await withUser(app, DAVE, (tx) =>
        onlyRow(
          tx.$queryRaw<{ invites: bigint; workspaces: bigint }[]>`
            SELECT (SELECT count(*) FROM invites) AS invites,
                   (SELECT count(*) FROM workspaces) AS workspaces`,
        ),
      );

      expect(policies).toEqual([
        { tablename: "invites", roles: "s4_migrator", cmd: "SELECT", qual: "true" },
        { tablename: "workspaces", roles: "s4_migrator", cmd: "SELECT", qual: "true" },
      ]);
      expect(counts).toEqual({ invites: 0n, workspaces: 0n });
      expect(withOnlyUser).toEqual({ invites: 0n, workspaces: 0n });
    });
  });
});
