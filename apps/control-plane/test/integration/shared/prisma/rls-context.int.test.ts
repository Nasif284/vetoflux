import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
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
