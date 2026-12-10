import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  setInviteTokenHash,
  withUser,
  withWorkspace,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const WORKSPACE = "0190a1b2-0000-7000-8000-0000000000aa";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

interface SettingRow {
  v: string | null;
}

function firstValue(rows: SettingRow[]): string | null {
  const row = rows[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row.v;
}

// Unset after a transaction-local set is "" on a reused connection, NULL on a fresh one.
function expectUnset(value: string | null): void {
  expect(value === null || value === "").toBe(true);
}

describe("RLS context", () => {
  const { urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const clients: PrismaClient[] = [];
  let migrator: PrismaClient;

  function connect(url: string, options?: { maxConnections?: number }): PrismaClient {
    const client = createPrismaClient(url, options);
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    migrator = connect(requireUrl(urls, "s4_migrator"));
    await migrator.$executeRaw`CREATE TABLE IF NOT EXISTS rls_probe (id int)`;
    await migrator.$executeRaw`GRANT SELECT, INSERT ON rls_probe TO s4_app`;
  });

  afterAll(async () => {
    await migrator.$executeRaw`DROP TABLE IF EXISTS rls_probe`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("withUser sets app.user_id only inside its transaction", async () => {
    const prisma = connect(appUrl);

    const inside = await withUser(prisma, USER_A, async (tx) =>
      firstValue(
        await tx.$queryRaw<SettingRow[]>`SELECT current_setting('app.user_id', true) AS v`,
      ),
    );
    const after = firstValue(
      await prisma.$queryRaw<SettingRow[]>`SELECT current_setting('app.user_id', true) AS v`,
    );

    expect(inside).toBe(USER_A);
    expectUnset(after);
  });

  it("the setting does not leak to the next transaction on the same pooled connection", async () => {
    const prisma = connect(appUrl, { maxConnections: 1 });

    await withUser(prisma, USER_A, () => Promise.resolve());
    const between = firstValue(
      await prisma.$transaction(
        (tx) => tx.$queryRaw<SettingRow[]>`SELECT current_setting('app.user_id', true) AS v`,
      ),
    );
    const next = await withUser(prisma, USER_B, async (tx) =>
      firstValue(
        await tx.$queryRaw<SettingRow[]>`SELECT current_setting('app.user_id', true) AS v`,
      ),
    );

    expectUnset(between);
    expect(next).toBe(USER_B);
  });

  it("withWorkspace sets app.workspace_id and app.user_id inside its transaction", async () => {
    const prisma = connect(appUrl);

    const inside = await withWorkspace(
      prisma,
      { workspaceId: WORKSPACE, userId: USER_A },
      async (tx) => {
        const workspace = firstValue(
          await tx.$queryRaw<SettingRow[]>`SELECT current_setting('app.workspace_id', true) AS v`,
        );
        const user = firstValue(
          await tx.$queryRaw<SettingRow[]>`SELECT current_setting('app.user_id', true) AS v`,
        );
        return { workspace, user };
      },
    );

    expect(inside).toEqual({ workspace: WORKSPACE, user: USER_A });
  });

  it("withWorkspace rolls back the transaction when work throws", async () => {
    const prisma = connect(appUrl);
    const failure = new Error("work failed");

    await expect(
      withWorkspace(prisma, { workspaceId: WORKSPACE, userId: USER_A }, async (tx) => {
        await tx.$executeRaw`INSERT INTO rls_probe (id) VALUES (1)`;
        throw failure;
      }),
    ).rejects.toBe(failure);

    const rows = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM rls_probe`;
    expect(rows[0]?.n).toBe(0n);
  });

  it("a value with quotes is stored as data, not SQL", async () => {
    const prisma = connect(appUrl);
    const hostile = "x'); DROP TABLE rls_probe; --";

    const stored = await withUser(prisma, hostile, async (tx) =>
      firstValue(
        await tx.$queryRaw<SettingRow[]>`SELECT current_setting('app.user_id', true) AS v`,
      ),
    );

    expect(stored).toBe(hostile);
    const rows = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM rls_probe`;
    expect(rows[0]?.n).toBe(0n);
  });
});

describe("setInviteTokenHash", () => {
  const { adminUrl, urls } = inject("postgres");
  const INVITE_HASH = new Uint8Array(32).fill(0xa1);
  const OTHER_HASH = new Uint8Array(32).fill(0xb2);
  const INVITE_A = "0190a1b2-0000-7000-8000-000000000101";
  const INVITE_B = "0190a1b2-0000-7000-8000-000000000102";
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;

  function connect(url: string, options?: { maxConnections?: number }): PrismaClient {
    const client = createPrismaClient(url, options);
    clients.push(client);
    return client;
  }

  function seedInvite(id: string, email: string, hash: Uint8Array): Promise<number> {
    const hex = Buffer.from(hash).toString("hex");
    return admin.$executeRaw`
      INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
      VALUES (${id}::uuid, ${WORKSPACE}::uuid, ${email}::citext, 'viewer', decode(${hex}, 'hex'),
              now() + interval '3 days', ${USER_A}::uuid)`;
  }

  beforeAll(async () => {
    admin = connect(adminUrl);
    await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
      VALUES (${USER_A}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now())`;
    await admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${WORKSPACE}::uuid, 'workspace-a', 'Workspace A', 'active', ${USER_A}::uuid, now())`;
    await seedInvite(INVITE_A, "carol@example.com", INVITE_HASH);
    await seedInvite(INVITE_B, "dave@example.com", OTHER_HASH);
  });

  afterAll(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("makes own_invite show only the invite with that hash", async () => {
    const app = connect(requireUrl(urls, "s4_app"));

    const rows = await app.$transaction(async (tx) => {
      await setInviteTokenHash(tx, INVITE_HASH);
      return tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM invites`;
    });

    expect(rows).toEqual([{ id: INVITE_A }]);
  });

  it("stores the hash as lower-case hex, only inside its transaction", async () => {
    const app = connect(requireUrl(urls, "s4_app"), { maxConnections: 1 });

    const inside = await app.$transaction(async (tx) => {
      await setInviteTokenHash(tx, INVITE_HASH);
      return firstValue(
        await tx.$queryRaw<
          SettingRow[]
        >`SELECT current_setting('app.invite_token_hash', true) AS v`,
      );
    });
    const next = await app.$transaction(async (tx) => ({
      setting: firstValue(
        await tx.$queryRaw<
          SettingRow[]
        >`SELECT current_setting('app.invite_token_hash', true) AS v`,
      ),
      invites: await tx.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM invites`,
    }));

    expect(inside).toBe("a1".repeat(32));
    expectUnset(next.setting);
    expect(next.invites).toEqual([]);
  });
});
