import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const WORKSPACE = "0190a1b2-0000-7000-8000-0000000000aa";

const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";

const LOGIN_A = "0190a1b2-0000-7000-8000-0000000001a0";
const LOGIN_B = "0190a1b2-0000-7000-8000-0000000001b0";
const REFRESH_A = "0190a1b2-0000-7000-8000-0000000002a0";
const REFRESH_B = "0190a1b2-0000-7000-8000-0000000002b0";
const ACTION_A = "0190a1b2-0000-7000-8000-0000000003a0";
const ACTION_B = "0190a1b2-0000-7000-8000-0000000003b0";

const REFRESH_HASH_A = "a1a1a1a1";
const REFRESH_HASH_B = "b1b1b1b1";
const ACTION_HASH_A = "a2a2a2a2";
const ACTION_HASH_B = "b2b2b2b2";

const DAY_MS = 24 * 60 * 60 * 1000;

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY_MS);
}

interface IUserOptions {
  displayName?: string;
  failedLoginCount?: number;
}

function insertUser(
  db: Queryable,
  id: string,
  email: string,
  options: IUserOptions = {},
): Promise<number> {
  const displayName = options.displayName ?? "Test User";
  const failedLoginCount = options.failedLoginCount ?? 0;
  return db.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, failed_login_count, updated_at, version)
    VALUES (${id}::uuid, ${email}::citext, ${displayName}, 'stamp', now(), ${failedLoginCount}, now(), 1)`;
}

function insertExternalLogin(
  db: Queryable,
  id: string,
  userId: string,
  provider: string,
  providerUserId: string,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO user_external_logins (id, user_id, provider, provider_user_id)
    VALUES (${id}::uuid, ${userId}::uuid, ${provider}, ${providerUserId})`;
}

interface IRefreshTokenOptions {
  expiresAt?: Date;
  familyExpiresAt?: Date | null;
  revokedAt?: Date | null;
  replacedById?: string | null;
  userAgent?: string | null;
}

function insertRefreshToken(
  db: Queryable,
  id: string,
  userId: string,
  hashHex: string,
  options: IRefreshTokenOptions = {},
): Promise<number> {
  const expiresAt = options.expiresAt ?? daysFromNow(14);
  const familyExpiresAt =
    options.familyExpiresAt === undefined ? daysFromNow(30) : options.familyExpiresAt;
  const revokedAt = options.revokedAt ?? null;
  const replacedById = options.replacedById ?? null;
  const userAgent = options.userAgent ?? null;
  return db.$executeRaw`
    INSERT INTO refresh_tokens
      (id, user_id, token_hash, family_id, replaced_by_id, expires_at, family_expires_at, revoked_at, user_agent)
    VALUES
      (${id}::uuid, ${userId}::uuid, decode(${hashHex}, 'hex'), ${id}::uuid, ${replacedById}::uuid,
       ${expiresAt}::timestamptz, ${familyExpiresAt}::timestamptz, ${revokedAt}::timestamptz, ${userAgent})`;
}

interface IActionTokenOptions {
  purpose?: string;
  expiresAt?: Date;
  usedAt?: Date;
  createdAt?: Date;
}

const ACTION_TOKEN_LIFETIME_MS = 30 * 60 * 1000;

function insertActionToken(
  db: Queryable,
  id: string,
  userId: string,
  hashHex: string,
  options: IActionTokenOptions = {},
): Promise<number> {
  const purpose = options.purpose ?? "password_reset";
  if (options.usedAt === undefined && options.createdAt === undefined) {
    const expiresAt = options.expiresAt ?? new Date(Date.now() + ACTION_TOKEN_LIFETIME_MS);
    return db.$executeRaw`
      INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at)
      VALUES (${id}::uuid, ${userId}::uuid, ${purpose}, decode(${hashHex}, 'hex'),
              ${expiresAt}::timestamptz)`;
  }
  const createdAt = options.createdAt ?? new Date();
  const expiresAt = options.expiresAt ?? new Date(createdAt.getTime() + ACTION_TOKEN_LIFETIME_MS);
  const usedAt = options.usedAt ?? null;
  return db.$executeRaw`
    INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at)
    VALUES (${id}::uuid, ${userId}::uuid, ${purpose}, decode(${hashHex}, 'hex'),
            ${expiresAt}::timestamptz, ${usedAt}::timestamptz, ${createdAt}::timestamptz)`;
}

interface IOutboxOptions {
  workspaceId?: string | null;
  toEmail: string;
  template?: string;
}

function insertOutbox(db: Queryable, id: string, options: IOutboxOptions): Promise<number> {
  const workspaceId = options.workspaceId ?? null;
  const template = options.template ?? "password_reset";
  return db.$executeRaw`
    INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${options.toEmail}::citext, ${template}, decode('00', 'hex'))`;
}

interface IIdRow {
  id: string | null;
}

interface ICountRow {
  n: bigint;
}

interface IIdentityCounts {
  users: bigint;
  logins: bigint;
  refreshTokens: bigint;
  actionTokens: bigint;
}

async function countIdentityRows(db: Queryable): Promise<IIdentityCounts> {
  const rows = await db.$queryRaw<IIdentityCounts[]>`
    SELECT
      (SELECT count(*) FROM users) AS "users",
      (SELECT count(*) FROM user_external_logins) AS "logins",
      (SELECT count(*) FROM refresh_tokens) AS "refreshTokens",
      (SELECT count(*) FROM user_action_tokens) AS "actionTokens"`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row;
}

async function singleId(rows: Promise<IIdRow[]>): Promise<string | null> {
  const row = (await rows)[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row.id;
}

interface IValueRow {
  v: string | null;
}

async function singleValue(rows: Promise<IValueRow[]>): Promise<string | null> {
  const row = (await rows)[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row.v;
}

interface IIdentityTable {
  name: string;
  visibleIds(db: Queryable): Promise<IIdRow[]>;
  idOfUserA: string;
  idOfUserB: string;
  updateRowOfB(db: Queryable): Promise<number>;
  changedColumnOfB(db: Queryable): Promise<string | null>;
  insertRowForB(db: Queryable): Promise<number>;
  deleteAll(db: Queryable): Promise<number>;
}

const identityTables: IIdentityTable[] = [
  {
    name: "users",
    visibleIds: (db) => db.$queryRaw<IIdRow[]>`SELECT id::text AS id FROM users ORDER BY id`,
    idOfUserA: USER_A,
    idOfUserB: USER_B,
    updateRowOfB: (db) =>
      db.$executeRaw`UPDATE users SET display_name = 'Hacked' WHERE id = ${USER_B}::uuid`,
    changedColumnOfB: (db) =>
      singleValue(
        db.$queryRaw<IValueRow[]>`SELECT display_name AS v FROM users WHERE id = ${USER_B}::uuid`,
      ),
    insertRowForB: (db) => insertUser(db, USER_B, "mallory@example.com"),
    deleteAll: (db) => db.$executeRaw`DELETE FROM users`,
  },
  {
    name: "user_external_logins",
    visibleIds: (db) =>
      db.$queryRaw<IIdRow[]>`SELECT id::text AS id FROM user_external_logins ORDER BY id`,
    idOfUserA: LOGIN_A,
    idOfUserB: LOGIN_B,
    updateRowOfB: (db) =>
      db.$executeRaw`UPDATE user_external_logins SET provider_user_id = 'hacked' WHERE user_id = ${USER_B}::uuid`,
    changedColumnOfB: (db) =>
      singleValue(
        db.$queryRaw<
          IValueRow[]
        >`SELECT provider_user_id AS v FROM user_external_logins WHERE user_id = ${USER_B}::uuid`,
      ),
    insertRowForB: (db) =>
      insertExternalLogin(
        db,
        "0190a1b2-0000-7000-8000-0000000001c0",
        USER_B,
        "google",
        "google-mallory",
      ),
    deleteAll: (db) => db.$executeRaw`DELETE FROM user_external_logins`,
  },
  {
    name: "refresh_tokens",
    visibleIds: (db) =>
      db.$queryRaw<IIdRow[]>`SELECT id::text AS id FROM refresh_tokens ORDER BY id`,
    idOfUserA: REFRESH_A,
    idOfUserB: REFRESH_B,
    updateRowOfB: (db) =>
      db.$executeRaw`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = ${USER_B}::uuid`,
    changedColumnOfB: (db) =>
      singleValue(
        db.$queryRaw<
          IValueRow[]
        >`SELECT revoked_at::text AS v FROM refresh_tokens WHERE user_id = ${USER_B}::uuid`,
      ),
    insertRowForB: (db) =>
      insertRefreshToken(db, "0190a1b2-0000-7000-8000-0000000002c0", USER_B, "c1c1c1c1"),
    deleteAll: (db) => db.$executeRaw`DELETE FROM refresh_tokens`,
  },
  {
    name: "user_action_tokens",
    visibleIds: (db) =>
      db.$queryRaw<IIdRow[]>`SELECT id::text AS id FROM user_action_tokens ORDER BY id`,
    idOfUserA: ACTION_A,
    idOfUserB: ACTION_B,
    updateRowOfB: (db) =>
      db.$executeRaw`UPDATE user_action_tokens SET used_at = now() WHERE user_id = ${USER_B}::uuid`,
    changedColumnOfB: (db) =>
      singleValue(
        db.$queryRaw<
          IValueRow[]
        >`SELECT used_at::text AS v FROM user_action_tokens WHERE user_id = ${USER_B}::uuid`,
      ),
    insertRowForB: (db) =>
      insertActionToken(db, "0190a1b2-0000-7000-8000-0000000003c0", USER_B, "c2c2c2c2"),
    deleteAll: (db) => db.$executeRaw`DELETE FROM user_action_tokens`,
  },
];

describe("identity migration: row-level security, grants, lookups and checks", () => {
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
    await admin.$executeRaw`
      TRUNCATE email_outbox, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
    await insertUser(admin, USER_A, EMAIL_A, { displayName: "Alice" });
    await insertUser(admin, USER_B, EMAIL_B, { displayName: "Bob" });
    await insertExternalLogin(admin, LOGIN_A, USER_A, "google", "google-a");
    await insertExternalLogin(admin, LOGIN_B, USER_B, "google", "google-b");
    await insertRefreshToken(admin, REFRESH_A, USER_A, REFRESH_HASH_A);
    await insertRefreshToken(admin, REFRESH_B, USER_B, REFRESH_HASH_B);
    await insertActionToken(admin, ACTION_A, USER_A, ACTION_HASH_A);
    await insertActionToken(admin, ACTION_B, USER_B, ACTION_HASH_B);
  });

  describe("isolation between users", () => {
    for (const table of identityTables) {
      it(`${table.name}: user A's context reads only user A's rows`, async () => {
        const visible = await withUser(app, USER_A, (tx) => table.visibleIds(tx));

        expect(visible).toEqual([{ id: table.idOfUserA }]);
      });

      it(`${table.name}: user A's context cannot update user B's rows`, async () => {
        const before = await table.changedColumnOfB(admin);

        const changed = await withUser(app, USER_A, (tx) => table.updateRowOfB(tx));

        expect(changed).toBe(0);
        expect(await table.changedColumnOfB(admin)).toBe(before);
      });

      it(`${table.name}: user A's context cannot insert a row for user B`, async () => {
        await expect(withUser(app, USER_A, (tx) => table.insertRowForB(tx))).rejects.toThrow(
          /row-level security/i,
        );
      });

      it(`${table.name}: s4_app cannot delete, not even its own rows`, async () => {
        await expect(withUser(app, USER_A, (tx) => table.deleteAll(tx))).rejects.toThrow(
          /permission denied/i,
        );
      });
    }
  });

  describe("no app.user_id", () => {
    it("a fresh s4_app connection sees no identity rows", async () => {
      const fresh = connect(appUrl);

      const counts = await countIdentityRows(fresh);

      expect(counts).toEqual({ users: 0n, logins: 0n, refreshTokens: 0n, actionTokens: 0n });
    });

    it("a reused connection, where the setting is an empty string, sees no identity rows and does not error", async () => {
      const single = connect(appUrl, { maxConnections: 1 });
      await withUser(single, USER_A, () => Promise.resolve());

      const counts = await single.$transaction((tx) => countIdentityRows(tx));

      expect(counts).toEqual({ users: 0n, logins: 0n, refreshTokens: 0n, actionTokens: 0n });
    });
  });

  describe("email_outbox", () => {
    it("s4_app cannot read the outbox", async () => {
      await expect(
        withUser(
          app,
          USER_A,
          (tx) => tx.$queryRaw<ICountRow[]>`SELECT count(*) AS n FROM email_outbox`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app cannot update or delete outbox rows", async () => {
      await expect(
        withUser(app, USER_A, (tx) => tx.$executeRaw`UPDATE email_outbox SET status = 'sent'`),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        withUser(app, USER_A, (tx) => tx.$executeRaw`DELETE FROM email_outbox`),
      ).rejects.toThrow(/permission denied/i);
    });

    it("refuses an email to another user's address", async () => {
      await expect(
        withUser(app, USER_A, (tx) =>
          insertOutbox(tx, "0190a1b2-0000-7000-8000-0000000004a0", { toEmail: EMAIL_B }),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses an email that carries a workspace_id", async () => {
      await expect(
        withUser(app, USER_A, (tx) =>
          insertOutbox(tx, "0190a1b2-0000-7000-8000-0000000004a0", {
            toEmail: EMAIL_A,
            workspaceId: WORKSPACE,
            template: "invite",
          }),
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses an insert when app.user_id is not set", async () => {
      await expect(
        insertOutbox(app, "0190a1b2-0000-7000-8000-0000000004a0", { toEmail: EMAIL_A }),
      ).rejects.toThrow(/row-level security/i);
    });

    it("accepts an account email to the user's own address", async () => {
      const id = "0190a1b2-0000-7000-8000-0000000004a0";

      await withUser(app, USER_A, (tx) => insertOutbox(tx, id, { toEmail: EMAIL_A }));

      const rows = await admin.$queryRaw<IValueRow[]>`
        SELECT status AS v FROM email_outbox WHERE id = ${id}::uuid`;
      expect(rows).toEqual([{ v: "queued" }]);
    });
  });

  describe("lookup functions", () => {
    it("identity_user_id_by_email finds the user, ignores letter case, and gives null for an unknown email", async () => {
      const exact = await singleId(
        app.$queryRaw<IIdRow[]>`SELECT identity_user_id_by_email(${EMAIL_A}::citext)::text AS id`,
      );
      const otherCase = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_email(${"ALICE@Example.COM"}::citext)::text AS id`,
      );
      const unknown = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_email(${"nobody@example.com"}::citext)::text AS id`,
      );

      expect(exact).toBe(USER_A);
      expect(otherCase).toBe(USER_A);
      expect(unknown).toBeNull();
    });

    it("identity_user_id_by_refresh_token_hash finds active, rotated, revoked and expired tokens", async () => {
      await insertRefreshToken(admin, "0190a1b2-0000-7000-8000-0000000002d1", USER_A, "d1d1d1d1", {
        replacedById: REFRESH_A,
      });
      await insertRefreshToken(admin, "0190a1b2-0000-7000-8000-0000000002d2", USER_A, "d2d2d2d2", {
        revokedAt: new Date(),
      });
      await insertRefreshToken(admin, "0190a1b2-0000-7000-8000-0000000002d3", USER_A, "d3d3d3d3", {
        expiresAt: daysFromNow(-1),
      });

      for (const hashHex of [REFRESH_HASH_A, "d1d1d1d1", "d2d2d2d2", "d3d3d3d3"]) {
        const found = await singleId(
          app.$queryRaw<
            IIdRow[]
          >`SELECT identity_user_id_by_refresh_token_hash(decode(${hashHex}, 'hex'))::text AS id`,
        );
        expect(found).toBe(USER_A);
      }
    });

    it("identity_user_id_by_refresh_token_hash gives null for an unknown hash", async () => {
      const found = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_refresh_token_hash(decode('ffffffff', 'hex'))::text AS id`,
      );

      expect(found).toBeNull();
    });

    it("identity_user_id_by_action_token_hash finds used and expired tokens", async () => {
      await insertActionToken(admin, "0190a1b2-0000-7000-8000-0000000003d1", USER_A, "e1e1e1e1", {
        usedAt: new Date(),
      });
      await insertActionToken(admin, "0190a1b2-0000-7000-8000-0000000003d2", USER_A, "e2e2e2e2", {
        purpose: "password_reset",
        createdAt: new Date(daysFromNow(-1).getTime() - ACTION_TOKEN_LIFETIME_MS),
        expiresAt: daysFromNow(-1),
      });

      for (const hashHex of [ACTION_HASH_A, "e1e1e1e1", "e2e2e2e2"]) {
        const found = await singleId(
          app.$queryRaw<
            IIdRow[]
          >`SELECT identity_user_id_by_action_token_hash(decode(${hashHex}, 'hex'))::text AS id`,
        );
        expect(found).toBe(USER_A);
      }
    });

    it("identity_user_id_by_action_token_hash gives null for an unknown hash", async () => {
      const found = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_action_token_hash(decode('ffffffff', 'hex'))::text AS id`,
      );

      expect(found).toBeNull();
    });

    it("identity_user_id_by_external_login needs the exact provider and provider_user_id", async () => {
      const match = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_external_login('google', 'google-a')::text AS id`,
      );
      const otherCase = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_external_login('google', 'GOOGLE-A')::text AS id`,
      );
      const prefix = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_external_login('google', 'google-')::text AS id`,
      );
      const otherProvider = await singleId(
        app.$queryRaw<
          IIdRow[]
        >`SELECT identity_user_id_by_external_login('github', 'google-a')::text AS id`,
      );

      expect(match).toBe(USER_A);
      expect(otherCase).toBeNull();
      expect(prefix).toBeNull();
      expect(otherProvider).toBeNull();
    });
  });

  describe("lookup function definitions", () => {
    interface IFunctionRow {
      name: string;
      return_type: string;
      returns_set: boolean;
      security_definer: boolean;
      config: string[] | null;
      owner: string;
      public_can_execute: boolean;
      app_can_execute: boolean;
    }

    async function readLookupFunctions(): Promise<IFunctionRow[]> {
      return app.$queryRaw<IFunctionRow[]>`
        SELECT
          p.proname::text AS name,
          p.prorettype::regtype::text AS return_type,
          p.proretset AS returns_set,
          p.prosecdef AS security_definer,
          p.proconfig AS config,
          pg_get_userbyid(p.proowner)::text AS owner,
          has_function_privilege('public', p.oid, 'EXECUTE') AS public_can_execute,
          has_function_privilege('s4_app', p.oid, 'EXECUTE') AS app_can_execute
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname LIKE 'identity\\_user\\_id\\_by\\_%'
        ORDER BY p.proname`;
    }

    it("there are exactly the four lookup functions", async () => {
      const functions = await readLookupFunctions();

      expect(functions.map((f) => f.name)).toEqual([
        "identity_user_id_by_action_token_hash",
        "identity_user_id_by_email",
        "identity_user_id_by_external_login",
        "identity_user_id_by_refresh_token_hash",
      ]);
    });

    it("lookup functions return one uuid, not a set", async () => {
      const functions = await readLookupFunctions();

      expect(functions).toHaveLength(4);
      for (const f of functions) {
        expect(f.return_type).toBe("uuid");
        expect(f.returns_set).toBe(false);
      }
    });

    it("lookup functions are SECURITY DEFINER with a pinned search_path, owned by s4_migrator", async () => {
      const functions = await readLookupFunctions();

      expect(functions).toHaveLength(4);
      for (const f of functions) {
        expect(f.security_definer).toBe(true);
        expect(f.config).toContain("search_path=pg_catalog, public, pg_temp");
        expect(f.owner).toBe("s4_migrator");
      }
    });

    it("PUBLIC cannot execute the lookup functions, s4_app can", async () => {
      const functions = await readLookupFunctions();

      expect(functions).toHaveLength(4);
      for (const f of functions) {
        expect(f.public_can_execute).toBe(false);
        expect(f.app_can_execute).toBe(true);
      }
    });
  });

  describe("users: email uniqueness", () => {
    it("refuses an email that differs only by letter case", async () => {
      await insertUser(admin, "0190a1b2-0000-7000-8000-0000000000c1", "Carol@x.com");

      await expect(
        insertUser(admin, "0190a1b2-0000-7000-8000-0000000000c2", "carol@X.com"),
      ).rejects.toThrow(/unique|duplicate/i);
    });
  });

  describe("CHECK and NOT NULL constraints", () => {
    const NEW_USER = "0190a1b2-0000-7000-8000-0000000000d1";
    const NEW_ROW = "0190a1b2-0000-7000-8000-0000000005d1";

    it("users: display_name accepts 1 and 100 characters", async () => {
      await insertUser(admin, NEW_USER, "short@example.com", { displayName: "x" });
      await insertUser(admin, "0190a1b2-0000-7000-8000-0000000000d2", "long@example.com", {
        displayName: "x".repeat(100),
      });
    });

    it("users: refuses an empty display_name", async () => {
      await expect(
        insertUser(admin, NEW_USER, "c@example.com", { displayName: "" }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("users: refuses a display_name of 101 characters", async () => {
      await expect(
        insertUser(admin, NEW_USER, "c@example.com", { displayName: "x".repeat(101) }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("users: refuses a negative failed_login_count", async () => {
      await expect(
        insertUser(admin, NEW_USER, "c@example.com", { failedLoginCount: -1 }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("user_external_logins: refuses provider 'github'", async () => {
      await expect(insertExternalLogin(admin, NEW_ROW, USER_A, "github", "gh-1")).rejects.toThrow(
        /check constraint/i,
      );
    });

    it("user_external_logins: one provider account maps to one user", async () => {
      await expect(
        insertExternalLogin(admin, NEW_ROW, USER_B, "google", "google-a"),
      ).rejects.toThrow(/unique|duplicate/i);
    });

    it("users.email_verified_at NOT NULL refuses an unverified insert", async () => {
      await expect(
        admin.$executeRaw`
          INSERT INTO users (id, email, display_name, security_stamp, updated_at)
          VALUES (${NEW_USER}::uuid, 'unverified@example.com'::citext, 'Test User', 'stamp', now())`,
      ).rejects.toThrow(/not-null|null value/i);
    });

    it("user_action_tokens: refuses purpose 'email_verify'", async () => {
      await expect(
        insertActionToken(admin, NEW_ROW, USER_A, "f0f0f0f0", { purpose: "email_verify" }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("email_outbox: refuses template 'email_verify'", async () => {
      await expect(
        insertOutbox(admin, NEW_ROW, { toEmail: EMAIL_A, template: "email_verify" }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("user_action_tokens: refuses purpose 'other'", async () => {
      await expect(
        insertActionToken(admin, NEW_ROW, USER_A, "f1f1f1f1", { purpose: "other" }),
      ).rejects.toThrow(/check constraint/i);
    });

    it("refresh_tokens: refuses a user_agent of 501 characters and accepts 500", async () => {
      await expect(
        insertRefreshToken(admin, NEW_ROW, USER_A, "f2f2f2f2", { userAgent: "u".repeat(501) }),
      ).rejects.toThrow(/check constraint/i);

      await insertRefreshToken(admin, NEW_ROW, USER_A, "f2f2f2f2", { userAgent: "u".repeat(500) });
    });

    it("refresh_tokens: family_expires_at is required", async () => {
      await expect(
        insertRefreshToken(admin, NEW_ROW, USER_A, "f3f3f3f3", { familyExpiresAt: null }),
      ).rejects.toThrow(/not-null|null value/i);
    });

    it("email_outbox: refuses template 'other'", async () => {
      await expect(
        insertOutbox(admin, NEW_ROW, { toEmail: EMAIL_A, template: "other" }),
      ).rejects.toThrow(/check constraint/i);
    });
  });
});
