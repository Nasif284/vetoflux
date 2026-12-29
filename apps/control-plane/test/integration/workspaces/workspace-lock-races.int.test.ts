import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { PrismaUpstreamRepository } from "../../../src/modules/upstreams/infrastructure/repositories/prisma-upstream.repository.ts";
import { PrismaWorkspaceRepository } from "../../../src/modules/workspaces/infrastructure/repositories/prisma-workspace.repository.ts";
import { ConfigPublicationReasons } from "../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { WorkspaceId } from "../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { requestConfigPublication } from "../../../src/shared/infrastructure/prisma/config-publication-requester.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  type TransactionClient,
  withWorkspace,
} from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  WORKSPACE_A,
  buildUpstream,
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
} from "../upstreams/upstreams-seed.ts";

// Below Prisma's 5 s transaction timeout, so a stuck step fails here with its own name.
const STEP_LIMIT_MS = 3_000;
const POLL_MS = 20;

interface IDeferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): IDeferred<T> {
  let settle: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, resolve: (value) => settle?.(value) };
}

interface IGate {
  opened: Promise<boolean>;
  open: () => void;
}

function gate(): IGate {
  const { promise, resolve } = deferred<boolean>();
  return {
    opened: promise,
    open: () => {
      resolve(true);
    },
  };
}

async function within<T>(work: Promise<T>, step: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`timed out after ${String(STEP_LIMIT_MS)} ms: ${step}`));
    }, STEP_LIMIT_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function backendPid(tx: TransactionClient): Promise<number> {
  const rows = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
  const pid = rows[0]?.pid;
  if (pid === undefined) {
    throw new Error("test setup: no backend pid");
  }
  return pid;
}

describe("workspace row lock races", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  const workspaceId = WorkspaceId.create(WORKSPACE_A);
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
    await seedUsersAndWorkspaces(admin);
  });

  function inA<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, work);
  }

  async function waitForLockWait(pid: number, step: string): Promise<void> {
    const deadline = Date.now() + STEP_LIMIT_MS;
    while (Date.now() < deadline) {
      const rows = await admin.$queryRaw<{ waiting: boolean }[]>`
        SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = ${pid}::int`;
      if (rows[0]?.waiting === true) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    throw new Error(`never waited for a lock: ${step}`);
  }

  async function configVersion(): Promise<bigint> {
    const rows = await admin.$queryRaw<{ version: bigint }[]>`
      SELECT config_version AS version FROM workspaces WHERE id = ${WORKSPACE_A}::uuid`;
    const version = rows[0]?.version;
    if (version === undefined) {
      throw new Error("test setup: no workspace");
    }
    return version;
  }

  function addUpstream(tx: TransactionClient, n: number): Promise<void> {
    const upstream = buildUpstream({ id: rowId(n), name: `mcp-${String(n)}` });
    return new PrismaUpstreamRepository(tx).insert(upstream);
  }

  it("lets two config changes and one workspace lock all finish, with no deadlock", async () => {
    const versionBefore = await configVersion();
    const firstRequested = gate();
    const releaseFirst = gate();
    const thirdInserted = gate();
    const startThirdRequest = gate();
    const secondPid = deferred<number>();
    let thirdPid = 0;
    const running: Promise<unknown>[] = [];

    function started<T>(work: Promise<T>): Promise<T> {
      // Handled here so that a failure in one step cannot surface as an unhandled rejection.
      running.push(work.catch(() => undefined));
      return work;
    }

    try {
      const first = started(
        inA(async (tx) => {
          await addUpstream(tx, 101);
          await requestConfigPublication(tx, ConfigPublicationReasons.UPSTREAM_CHANGED);
          firstRequested.open();
          await releaseFirst.opened;
        }),
      );
      await within(Promise.race([firstRequested.opened, first]), "first change requests");

      const third = started(
        inA(async (tx) => {
          thirdPid = await backendPid(tx);
          await addUpstream(tx, 103);
          thirdInserted.open();
          await startThirdRequest.opened;
          await requestConfigPublication(tx, ConfigPublicationReasons.UPSTREAM_CHANGED);
        }),
      );
      await within(Promise.race([thirdInserted.opened, third]), "third change inserts");

      const second = started(
        inA(async (tx) => {
          secondPid.resolve(await backendPid(tx));
          return new PrismaWorkspaceRepository(tx).lockById(workspaceId);
        }),
      );
      const pid = await within(secondPid.promise, "workspace lock starts");
      await waitForLockWait(pid, "the workspace lock behind the open changes");

      startThirdRequest.open();
      await waitForLockWait(thirdPid, "the third change behind the first one");

      releaseFirst.open();
      const results = await within(
        Promise.allSettled([first, second, third]),
        "all three transactions finish",
      );

      expect(results.filter((result) => result.status === "rejected")).toEqual([]);
      expect(results[1]).toMatchObject({ status: "fulfilled", value: { id: workspaceId } });
      expect(await configVersion()).toBe(versionBefore + 2n);
    } finally {
      releaseFirst.open();
      startThirdRequest.open();
      await Promise.all(running);
    }
  });

  it("makes a second workspace lock wait until the first transaction ends", async () => {
    const firstLocked = gate();
    const releaseFirst = gate();
    const secondPid = deferred<number>();
    const order: string[] = [];
    const running: Promise<unknown>[] = [];

    try {
      const first = inA(async (tx) => {
        await new PrismaWorkspaceRepository(tx).lockById(workspaceId);
        firstLocked.open();
        await releaseFirst.opened;
        order.push("first ends");
      });
      running.push(first.catch(() => undefined));
      await within(Promise.race([firstLocked.opened, first]), "first lock");

      const second = inA(async (tx) => {
        secondPid.resolve(await backendPid(tx));
        const workspace = await new PrismaWorkspaceRepository(tx).lockById(workspaceId);
        order.push("second locked");
        return workspace;
      });
      running.push(second.catch(() => undefined));
      const pid = await within(secondPid.promise, "second lock starts");
      await waitForLockWait(pid, "the second workspace lock");

      releaseFirst.open();
      const [, workspace] = await within(Promise.all([first, second]), "both locks finish");

      expect(workspace?.id.value).toBe(WORKSPACE_A);
      expect(order).toEqual(["first ends", "second locked"]);
    } finally {
      releaseFirst.open();
      await Promise.all(running);
    }
  });
});
