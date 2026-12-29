import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { ConfigPublicationReasons } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { requestConfigPublication } from "../../../../src/shared/infrastructure/prisma/config-publication-requester.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  type TransactionClient,
  withUser,
  withWorkspace,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";

interface IPublicationRow {
  workspaceId: string;
  configVersion: bigint;
  reason: string;
  redisStatus: string;
  publishedBy: string | null;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("requestConfigPublication", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 4 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
      VALUES (${USER_A}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now())`;
    await admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${WORKSPACE_A}::uuid, 'workspace-a', 'Workspace A', 'active', ${USER_A}::uuid, now())`;
  });

  function inWorkspaceA<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, work);
  }

  function publications(): Promise<IPublicationRow[]> {
    return admin.$queryRaw<IPublicationRow[]>`
      SELECT workspace_id::text AS "workspaceId", config_version AS "configVersion", reason,
             redis_status AS "redisStatus", published_by::text AS "publishedBy"
      FROM config_publications ORDER BY config_version`;
  }

  async function configVersion(): Promise<bigint | undefined> {
    const rows = await admin.$queryRaw<{ configVersion: bigint }[]>`
      SELECT config_version AS "configVersion" FROM workspaces WHERE id = ${WORKSPACE_A}::uuid`;
    return rows[0]?.configVersion;
  }

  it("returns the new version as a bigint and leaves one pending row by the acting user", async () => {
    const version = await inWorkspaceA((tx) =>
      requestConfigPublication(tx, ConfigPublicationReasons.KEY_REVOKED),
    );

    expect(version).toBe(1n);
    expect(await publications()).toStrictEqual([
      {
        workspaceId: WORKSPACE_A,
        configVersion: 1n,
        reason: ConfigPublicationReasons.KEY_REVOKED,
        redisStatus: "pending",
        publishedBy: USER_A,
      },
    ]);
  });

  it("gives consecutive versions to consecutive requests", async () => {
    const request = (): Promise<bigint> =>
      inWorkspaceA((tx) => requestConfigPublication(tx, ConfigPublicationReasons.AGENT_CHANGED));

    const first = await request();
    const second = await request();

    expect([first, second]).toStrictEqual([1n, 2n]);
    expect((await publications()).map((row) => row.configVersion)).toStrictEqual([1n, 2n]);
  });

  it("rejects without a workspace context and writes nothing", async () => {
    const error = await rejectionOf(
      withUser(app, USER_A, (tx) =>
        requestConfigPublication(tx, ConfigPublicationReasons.AGENT_CHANGED),
      ),
    );

    expect(String(error)).toMatch(/42501|insufficient_privilege|no workspace context/i);
    expect(await publications()).toStrictEqual([]);
    expect(await configVersion()).toBe(0n);
  });

  it("rejects the manual reason and writes nothing", async () => {
    const error = await rejectionOf(
      inWorkspaceA((tx) => requestConfigPublication(tx, ConfigPublicationReasons.MANUAL)),
    );

    expect(String(error)).toMatch(/22023|invalid_parameter_value|invalid reason/i);
    expect(await publications()).toStrictEqual([]);
    expect(await configVersion()).toBe(0n);
  });

  it("rolls back the version and the row with the surrounding transaction", async () => {
    const error = await rejectionOf(
      inWorkspaceA(async (tx) => {
        await requestConfigPublication(tx, ConfigPublicationReasons.AGENT_CHANGED);
        throw new Error("abort after the request");
      }),
    );

    expect(String(error)).toContain("abort after the request");
    expect(await publications()).toStrictEqual([]);
    expect(await configVersion()).toBe(0n);
  });

  it("returns a version above Number.MAX_SAFE_INTEGER exactly", async () => {
    await admin.$executeRaw`
      UPDATE workspaces SET config_version = 9007199254740992 WHERE id = ${WORKSPACE_A}::uuid`;

    const version = await inWorkspaceA((tx) =>
      requestConfigPublication(tx, ConfigPublicationReasons.AGENT_CHANGED),
    );

    expect(version).toBe(9_007_199_254_740_993n);
  });
});
