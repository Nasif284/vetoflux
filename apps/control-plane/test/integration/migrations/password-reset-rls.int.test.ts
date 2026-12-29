import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser } from "../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";

const OPEN_A = "0190a1b2-0000-7000-8000-0000000003a0";
const USED_A = "0190a1b2-0000-7000-8000-0000000003a1";
const OPEN_B = "0190a1b2-0000-7000-8000-0000000003b0";
const NEW_ROW = "0190a1b2-0000-7000-8000-0000000003c0";
const OUTBOX_ROW = "0190a1b2-0000-7000-8000-0000000004c0";

const MINUTE_MS = 60 * 1000;

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function minutesFromNow(minutes: number): Date {
  return new Date(Date.now() + minutes * MINUTE_MS);
}

function insertUser(db: Queryable, id: string, email: string): Promise<number> {
  return db.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now(), 1)`;
}

function insertTokenAsAdmin(
  db: Queryable,
  id: string,
  userId: string,
  hashHex: string,
  options: { expiresAt?: Date; usedAt?: Date | null; createdAt?: Date } = {},
): Promise<number> {
  const createdAt = options.createdAt ?? null;
  const expiresAt = options.expiresAt ?? minutesFromNow(30);
  const usedAt = options.usedAt ?? null;
  return db.$executeRaw`
    INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at)
    VALUES (${id}::uuid, ${userId}::uuid, 'password_reset', decode(${hashHex}, 'hex'),
            ${expiresAt}::timestamptz, ${usedAt}::timestamptz,
            COALESCE(${createdAt}::timestamptz, now()))`;
}

function insertTokenAsApp(
  db: Queryable,
  id: string,
  userId: string,
  hashHex: string,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, requested_ip)
    VALUES (${id}::uuid, ${userId}::uuid, 'password_reset', decode(${hashHex}, 'hex'),
            ${minutesFromNow(30)}::timestamptz, '203.0.113.9'::inet)`;
}

function insertOutbox(
  db: Queryable,
  toEmail: string,
  template: string,
  workspaceId: string | null = null,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc)
    VALUES (${OUTBOX_ROW}::uuid, ${workspaceId}::uuid, ${toEmail}::citext, ${template},
            decode('00', 'hex'))`;
}

interface IIdRow {
  id: string;
}

interface IUsedRow {
  usedAt: Date | null;
}

describe("password-reset migration: user_action_tokens grants, checks and policies; account emails", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  async function usedAtOf(id: string): Promise<Date | null> {
    const rows = await admin.$queryRaw<IUsedRow[]>`
      SELECT used_at AS "usedAt" FROM user_action_tokens WHERE id = ${id}::uuid`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error(`no action token ${id}`);
    }
    return row.usedAt;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE email_outbox, user_action_tokens, users CASCADE`;
    await insertUser(admin, USER_A, EMAIL_A);
    await insertUser(admin, USER_B, EMAIL_B);
    await insertTokenAsAdmin(admin, OPEN_A, USER_A, "a1a1a1a1");
    await insertTokenAsAdmin(admin, USED_A, USER_A, "a2a2a2a2", { usedAt: new Date() });
    await insertTokenAsAdmin(admin, OPEN_B, USER_B, "b1b1b1b1");
  });

  describe("user_action_tokens: s4_app cannot update any column but used_at, cannot set used_at back to null, and cannot write created_at or used_at on insert", () => {
    const forbiddenUpdates: [string, (db: Queryable) => Promise<number>][] = [
      [
        "expires_at",
        (db) =>
          db.$executeRaw`UPDATE user_action_tokens SET expires_at = now() + interval '10 minutes' WHERE id = ${OPEN_A}::uuid`,
      ],
      [
        "token_hash",
        (db) =>
          db.$executeRaw`UPDATE user_action_tokens SET token_hash = decode('ffff', 'hex') WHERE id = ${OPEN_A}::uuid`,
      ],
      [
        "user_id",
        (db) =>
          db.$executeRaw`UPDATE user_action_tokens SET user_id = ${USER_B}::uuid WHERE id = ${OPEN_A}::uuid`,
      ],
      [
        "purpose",
        (db) =>
          db.$executeRaw`UPDATE user_action_tokens SET purpose = 'password_reset' WHERE id = ${OPEN_A}::uuid`,
      ],
      [
        "created_at",
        (db) =>
          db.$executeRaw`UPDATE user_action_tokens SET created_at = now() WHERE id = ${OPEN_A}::uuid`,
      ],
      [
        "requested_ip",
        (db) =>
          db.$executeRaw`UPDATE user_action_tokens SET requested_ip = '198.51.100.1'::inet WHERE id = ${OPEN_A}::uuid`,
      ],
    ];
    for (const [column, update] of forbiddenUpdates) {
      it(`refuses an UPDATE of ${column}`, async () => {
        await expect(withUser(app, USER_A, (tx) => update(tx))).rejects.toThrow(
          /permission denied/i,
        );
      });
    }

    it("marks an unused token used", async () => {
      const changed = await withUser(
        app,
        USER_A,
        (tx) =>
          tx.$executeRaw`UPDATE user_action_tokens SET used_at = now() WHERE id = ${OPEN_A}::uuid`,
      );

      expect(changed).toBe(1);
      expect(await usedAtOf(OPEN_A)).not.toBeNull();
    });

    it("cannot reopen a used token, and cannot set an unused one to null", async () => {
      const reopened = await withUser(
        app,
        USER_A,
        (tx) =>
          tx.$executeRaw`UPDATE user_action_tokens SET used_at = NULL WHERE id = ${USED_A}::uuid`,
      );
      expect(reopened).toBe(0);
      expect(await usedAtOf(USED_A)).not.toBeNull();

      await expect(
        withUser(
          app,
          USER_A,
          (tx) =>
            tx.$executeRaw`UPDATE user_action_tokens SET used_at = NULL WHERE id = ${OPEN_A}::uuid`,
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    it("a used token cannot be used again (its used_at never changes)", async () => {
      const before = await usedAtOf(USED_A);

      const changed = await withUser(
        app,
        USER_A,
        (tx) =>
          tx.$executeRaw`UPDATE user_action_tokens SET used_at = now() + interval '1 second' WHERE id = ${USED_A}::uuid`,
      );

      expect(changed).toBe(0);
      expect(await usedAtOf(USED_A)).toEqual(before);
    });

    it("inserts its own token with only the granted columns; the database sets created_at", async () => {
      await withUser(app, USER_A, (tx) => insertTokenAsApp(tx, NEW_ROW, USER_A, "c1c1c1c1"));

      const rows = await admin.$queryRaw<{ fresh: boolean }[]>`
        SELECT created_at > now() - interval '1 minute' AS fresh
        FROM user_action_tokens WHERE id = ${NEW_ROW}::uuid`;
      expect(rows).toEqual([{ fresh: true }]);
    });

    it("refuses an insert that writes created_at", async () => {
      await expect(
        withUser(
          app,
          USER_A,
          (tx) => tx.$executeRaw`
            INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, created_at)
            VALUES (${NEW_ROW}::uuid, ${USER_A}::uuid, 'password_reset', decode('c1c1', 'hex'),
                    ${minutesFromNow(30)}::timestamptz, now() - interval '1 day')`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("refuses an insert that writes used_at", async () => {
      await expect(
        withUser(
          app,
          USER_A,
          (tx) => tx.$executeRaw`
            INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, used_at)
            VALUES (${NEW_ROW}::uuid, ${USER_A}::uuid, 'password_reset', decode('c1c1', 'hex'),
                    ${minutesFromNow(30)}::timestamptz, now())`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app still cannot delete a token", async () => {
      await expect(
        withUser(
          app,
          USER_A,
          (tx) => tx.$executeRaw`DELETE FROM user_action_tokens WHERE id = ${OPEN_A}::uuid`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });
  });

  describe("user_action_tokens: a token living longer than 31 minutes, or used before it was created, is refused by CHECK", () => {
    it("refuses a token that expires 32 minutes after it was created", async () => {
      await expect(
        insertTokenAsAdmin(admin, NEW_ROW, USER_A, "d1d1d1d1", { expiresAt: minutesFromNow(32) }),
      ).rejects.toThrow(/ck_user_action_tokens__expires_at/);
    });

    it("refuses a token that expires before it was created", async () => {
      await expect(
        insertTokenAsAdmin(admin, NEW_ROW, USER_A, "d1d1d1d1", { expiresAt: minutesFromNow(-1) }),
      ).rejects.toThrow(/ck_user_action_tokens__expires_at/);
    });

    it("accepts the 30-minute lifetime", async () => {
      await insertTokenAsAdmin(admin, NEW_ROW, USER_A, "d1d1d1d1", {
        expiresAt: minutesFromNow(30),
      });
    });

    it("refuses a used_at more than a minute before created_at", async () => {
      await expect(
        insertTokenAsAdmin(admin, NEW_ROW, USER_A, "d1d1d1d1", { usedAt: minutesFromNow(-2) }),
      ).rejects.toThrow(/ck_user_action_tokens__used_at/);
    });

    it("refuses an UPDATE that sets used_at before created_at", async () => {
      await expect(
        withUser(
          app,
          USER_A,
          (tx) =>
            tx.$executeRaw`UPDATE user_action_tokens SET used_at = now() - interval '2 minutes' WHERE id = ${OPEN_A}::uuid`,
        ),
      ).rejects.toThrow(/ck_user_action_tokens__used_at/);
    });
  });

  describe("user_action_tokens: user A's context cannot read, insert or update user B's tokens; FOR UPDATE finds no used token", () => {
    it("reads only user A's tokens", async () => {
      const rows = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<IIdRow[]>`SELECT id::text AS id FROM user_action_tokens ORDER BY id`,
      );

      expect(rows).toEqual([{ id: OPEN_A }, { id: USED_A }]);
    });

    it("cannot update user B's token", async () => {
      const changed = await withUser(
        app,
        USER_A,
        (tx) =>
          tx.$executeRaw`UPDATE user_action_tokens SET used_at = now() WHERE id = ${OPEN_B}::uuid`,
      );

      expect(changed).toBe(0);
      expect(await usedAtOf(OPEN_B)).toBeNull();
    });

    it("cannot insert a token for user B", async () => {
      await expect(
        withUser(app, USER_A, (tx) => insertTokenAsApp(tx, NEW_ROW, USER_B, "c1c1c1c1")),
      ).rejects.toThrow(/row-level security/i);
    });

    it("SELECT … FOR UPDATE finds the unused token but not the used one", async () => {
      const rows = await withUser(
        app,
        USER_A,
        (tx) =>
          tx.$queryRaw<
            IIdRow[]
          >`SELECT id::text AS id FROM user_action_tokens ORDER BY id FOR UPDATE`,
      );

      expect(rows).toEqual([{ id: OPEN_A }]);
    });
  });

  describe("email_outbox: account_email_insert refuses another user's address and any template but password_reset", () => {
    it("queues a password_reset email to the user's own address", async () => {
      const inserted = await withUser(app, USER_A, (tx) =>
        insertOutbox(tx, EMAIL_A, "password_reset"),
      );

      expect(inserted).toBe(1);
    });

    it("refuses a password_reset email to another user's address", async () => {
      await expect(
        withUser(app, USER_A, (tx) => insertOutbox(tx, EMAIL_B, "password_reset")),
      ).rejects.toThrow(/row-level security/i);
    });

    it("refuses an invite email without a workspace to the user's own address", async () => {
      await expect(
        withUser(app, USER_A, (tx) => insertOutbox(tx, EMAIL_A, "invite")),
      ).rejects.toThrow(/row-level security/i);
    });
  });
});
