import { ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  withUser,
  withWorkspace,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import { PrismaTransactionScope } from "../../../../src/shared/infrastructure/prisma/transaction-scope.ts";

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

interface TxidRow {
  txid: string;
}

function firstRow<R>(rows: R[]): R {
  const row = rows[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row;
}

async function currentUser(tx: TransactionClient): Promise<string | null> {
  const rows = await tx.$queryRaw<SettingRow[]>`SELECT current_setting('app.user_id', true) AS v`;
  return firstRow(rows).v;
}

async function currentTxid(tx: TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<TxidRow[]>`SELECT txid_current()::text AS txid`;
  return firstRow(rows).txid;
}

describe("PrismaTransactionScope", () => {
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
    await migrator.$executeRaw`CREATE TABLE IF NOT EXISTS scope_probe (id int)`;
    await migrator.$executeRaw`GRANT SELECT, INSERT ON scope_probe TO s4_app`;
  });

  afterAll(async () => {
    await migrator.$executeRaw`DROP TABLE IF EXISTS scope_probe`;
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("join without an open scope throws and opens no transaction", async () => {
    const prisma = connect(appUrl);
    const transaction = vi.spyOn(prisma, "$transaction");
    const scope = new PrismaTransactionScope(prisma);
    const work = vi.fn(() => Promise.resolve("ran"));

    await expect(scope.join(work)).rejects.toMatchObject({ code: ErrorCodes.INTERNAL });

    expect(work).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("confirm marks only the open scope; a new scope starts unconfirmed; confirm needs a scope", async () => {
    const prisma = connect(appUrl);
    const scope = new PrismaTransactionScope(prisma);

    const seen = await scope.run({ userId: USER_A }, async () => {
      const before = scope.isConfirmed();
      await scope.join(() => {
        scope.confirm();
        return Promise.resolve();
      });
      return { before, after: scope.isConfirmed() };
    });
    const next = await scope.run({ userId: USER_A }, () => Promise.resolve(scope.isConfirmed()));

    expect(seen).toEqual({ before: false, after: true });
    expect(next).toBe(false);
    expect(scope.isConfirmed()).toBe(false);
    expect(() => {
      scope.confirm();
    }).toThrow(expect.objectContaining({ code: ErrorCodes.INTERNAL }) as Error);
  });

  it("run refuses to open a second scope inside the first", async () => {
    const prisma = connect(appUrl);
    const scope = new PrismaTransactionScope(prisma);
    const inner = vi.fn(() => Promise.resolve("ran"));

    await expect(
      scope.run({ userId: USER_A }, () => scope.run({ userId: USER_A }, inner)),
    ).rejects.toMatchObject({ code: ErrorCodes.INTERNAL });

    expect(inner).not.toHaveBeenCalled();
  });

  it("work joined to a scope runs on the same transaction (same txid) and rolls back with it", async () => {
    const prisma = connect(appUrl);
    const scope = new PrismaTransactionScope(prisma);
    const failure = new Error("work failed");
    const seen: { runTxid?: string; joinTxid?: string; joinUser?: string | null } = {};

    await expect(
      scope.run({ userId: USER_A }, async (tx) => {
        seen.runTxid = await currentTxid(tx);
        await scope.join(async (joined) => {
          seen.joinTxid = await currentTxid(joined);
          seen.joinUser = await currentUser(joined);
          await joined.$executeRaw`INSERT INTO scope_probe (id) VALUES (1)`;
        });
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(seen.joinTxid).toBeDefined();
    expect(seen.joinTxid).toBe(seen.runTxid);
    expect(seen.joinUser).toBe(USER_A);
    const rows = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM scope_probe`;
    expect(firstRow(rows).n).toBe(0n);
  });

  it("withUser and withWorkspace inside an open scope still open their own transaction", async () => {
    const prisma = connect(appUrl, { maxConnections: 4 });
    const scope = new PrismaTransactionScope(prisma);

    const seen = await scope.run({ userId: USER_A }, async (tx) => ({
      scope: await currentTxid(tx),
      user: await withUser(prisma, USER_B, currentTxid),
      workspace: await withWorkspace(
        prisma,
        { workspaceId: WORKSPACE, userId: USER_B },
        currentTxid,
      ),
    }));

    expect(seen.user).not.toBe(seen.scope);
    expect(seen.workspace).not.toBe(seen.scope);
    expect(seen.workspace).not.toBe(seen.user);
  });

  it("two concurrent scopes never see each other's client", async () => {
    const prisma = connect(appUrl, { maxConnections: 4 });
    const scope = new PrismaTransactionScope(prisma);
    let arrived = 0;
    let release: () => void = () => undefined;
    const bothInside = new Promise<void>((resolve) => {
      release = resolve;
    });

    function runAs(userId: string): Promise<{ user: string | null; txid: string; own: string }> {
      return scope.run({ userId }, async (tx) => {
        // Wait until both scopes are open so they really overlap.
        arrived += 1;
        if (arrived === 2) {
          release();
        }
        await bothInside;
        const own = await currentTxid(tx);
        return scope.join(async (joined) => ({
          user: await currentUser(joined),
          txid: await currentTxid(joined),
          own,
        }));
      });
    }

    const [a, b] = await Promise.all([runAs(USER_A), runAs(USER_B)]);

    expect(a.user).toBe(USER_A);
    expect(b.user).toBe(USER_B);
    expect(a.txid).toBe(a.own);
    expect(b.txid).toBe(b.own);
    expect(a.txid).not.toBe(b.txid);
  });
});
