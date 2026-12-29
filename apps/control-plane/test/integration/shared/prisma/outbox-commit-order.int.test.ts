import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import type { IWorkspacesTransaction } from "../../../../src/modules/workspaces/application/ports/services/workspaces-transaction.port.ts";
import { CancelInviteUseCase } from "../../../../src/modules/workspaces/application/use-cases/invites/cancel-invite.use-case.ts";
import { RemoveMemberUseCase } from "../../../../src/modules/workspaces/application/use-cases/members/remove-member.use-case.ts";
import { PrismaWorkspacesTransaction } from "../../../../src/modules/workspaces/infrastructure/repositories/prisma/prisma-workspaces-transaction.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { writeConfigChange } from "../../../../src/shared/infrastructure/prisma/config-change-outbox-writer.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  withWorkspace,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import { PrismaTransactionScope } from "../../../../src/shared/infrastructure/prisma/transaction-scope.ts";
import { FixedClock } from "../../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";
import {
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../../upstreams/upstreams-seed.ts";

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

interface IOrderedRow {
  id: string;
  createdRank: number;
}

describe("outbox commit order", () => {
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
    await seedUsersAndWorkspaces(admin);
  });

  function inWorkspace<T>(
    workspaceId: string,
    work: (tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    const userId = workspaceId === WORKSPACE_A ? USER_A : USER_B;
    return withWorkspace(app, { workspaceId, userId }, work);
  }

  function writeEvent(tx: TransactionClient, id: string, workspaceId: string): Promise<void> {
    return writeConfigChange(tx, {
      id,
      workspaceId,
      eventType: "key.revoked",
      entityType: "agent_key",
      entityId: id,
      entityNameAtEvent: "",
      actorUserId: null,
      actorIp: null,
      changedFields: [],
      summary: "Key revoked.",
      configVersion: 0n,
    });
  }

  // The events by seq; createdRank is each row's position by created_at.
  function bySeq(): Promise<IOrderedRow[]> {
    return admin.$queryRaw<IOrderedRow[]>`
      SELECT id::text AS id, rank() OVER (ORDER BY created_at)::int AS "createdRank"
      FROM outbox_events ORDER BY seq`;
  }

  async function waitForAppLockWait(step: string): Promise<void> {
    const deadline = Date.now() + STEP_LIMIT_MS;
    while (Date.now() < deadline) {
      const rows = await admin.$queryRaw<unknown[]>`
        SELECT 1 AS waiting FROM pg_stat_activity
        WHERE usename = 's4_app' AND datname = current_database() AND wait_event_type = 'Lock'`;
      if (rows.length > 0) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    throw new Error(`never waited for a lock: ${step}`);
  }

  it("a change that started first but committed second gets the higher seq", async () => {
    const started = deferred<boolean>();
    const release = deferred<boolean>();
    const first = inWorkspace(WORKSPACE_A, async (tx) => {
      started.resolve(true);
      await release.promise;
      await writeEvent(tx, rowId(1), WORKSPACE_A);
    });
    try {
      await within(started.promise, "the first change starts");
      // A later transaction gets a later CURRENT_TIMESTAMP, so created_at differs.
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      await within(
        inWorkspace(WORKSPACE_A, (tx) => writeEvent(tx, rowId(2), WORKSPACE_A)),
        "the second change commits",
      );
    } finally {
      release.resolve(true);
    }
    await first;

    expect(await bySeq()).toEqual([
      { id: rowId(2), createdRank: 2 },
      { id: rowId(1), createdRank: 1 },
    ]);
  });

  it("a second insert in the same workspace waits for the first transaction to end", async () => {
    const inserted = deferred<boolean>();
    const release = deferred<boolean>();
    const order: string[] = [];
    const first = inWorkspace(WORKSPACE_A, async (tx) => {
      await writeEvent(tx, rowId(1), WORKSPACE_A);
      inserted.resolve(true);
      await release.promise;
      order.push("first ends");
    });
    let second: Promise<unknown> = Promise.resolve();
    try {
      await within(inserted.promise, "the first insert");
      second = inWorkspace(WORKSPACE_A, async (tx) => {
        await writeEvent(tx, rowId(2), WORKSPACE_A);
        order.push("second inserted");
      });
      second.catch(() => undefined);
      await waitForAppLockWait("the second insert behind the first transaction");
    } finally {
      release.resolve(true);
      await Promise.allSettled([first, second]);
    }
    await Promise.all([first, second]);

    expect(order).toEqual(["first ends", "second inserted"]);
    expect((await bySeq()).map((row) => row.id)).toEqual([rowId(1), rowId(2)]);
  });

  it("inserts in two workspaces do not wait for each other", async () => {
    const inserted = deferred<boolean>();
    const release = deferred<boolean>();
    const first = inWorkspace(WORKSPACE_A, async (tx) => {
      await writeEvent(tx, rowId(1), WORKSPACE_A);
      inserted.resolve(true);
      await release.promise;
    });
    try {
      await within(inserted.promise, "the first insert");
      await within(
        inWorkspace(WORKSPACE_B, (tx) => writeEvent(tx, rowId(2), WORKSPACE_B)),
        "the other workspace commits while the first is still open",
      );
    } finally {
      release.resolve(true);
    }
    await first;

    expect((await bySeq()).map((row) => row.id)).toEqual([rowId(1), rowId(2)]);
  });

  it("cancelling an invite while its creator is removed does not deadlock", async () => {
    const membershipId = rowId(21);
    const inviteId = rowId(31);
    await admin.$executeRaw`
      INSERT INTO memberships (id, workspace_id, user_id, role, updated_at)
      VALUES (${rowId(20)}::uuid, ${WORKSPACE_A}::uuid, ${USER_A}::uuid, 'owner', now()),
             (${membershipId}::uuid, ${WORKSPACE_A}::uuid, ${USER_B}::uuid, 'admin', now())`;
    await admin.$executeRaw`
      INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
      VALUES (${inviteId}::uuid, ${WORKSPACE_A}::uuid, 'carol@example.com'::citext, 'approver',
              ${Buffer.alloc(32, 5)}::bytea, now() + interval '3 days', ${USER_B}::uuid)`;
    const ids = new SequentialIdGenerator();
    const transaction = new PrismaWorkspacesTransaction(
      app,
      { emailPayloadKey: new Uint8Array(32).fill(9), newId: () => ids.newId() },
      new PrismaTransactionScope(app),
    );
    const inviteLocked = deferred<boolean>();
    const release = deferred<boolean>();
    // The real transaction, paused right after the cancel has locked the invite.
    const paused: IWorkspacesTransaction = {
      asUser: (userId, work) => transaction.asUser(userId, work),
      asNewWorkspace: (id, userId, work) => transaction.asNewWorkspace(id, userId, work),
      asInviteToken: (userId, hash, work) => transaction.asInviteToken(userId, hash, work),
      asInviteTokenHolder: (hash, work) => transaction.asInviteTokenHolder(hash, work),
      withinInviteSignUp: (userId, hash, work) =>
        transaction.withinInviteSignUp(userId, hash, work),
      asWorkspace: (context, work) =>
        transaction.asWorkspace(context, (repositories) => {
          const find = repositories.invites.findByIdForUpdate.bind(repositories.invites);
          repositories.invites.findByIdForUpdate = async (workspaceId, id) => {
            const invite = await find(workspaceId, id);
            inviteLocked.resolve(true);
            await release.promise;
            return invite;
          };
          return work(repositories);
        }),
    };
    const clock = new FixedClock(new Date());
    const caller = {
      workspaceId: WorkspaceId.create(WORKSPACE_A),
      userId: UserId.create(USER_A),
      ip: "203.0.113.7",
    };

    const cancel = new CancelInviteUseCase({ transaction: paused, clock }).execute({
      ...caller,
      inviteId,
    });
    cancel.catch(() => undefined);
    let remove: Promise<void>;
    try {
      await within(Promise.race([inviteLocked.promise, cancel]), "the cancel locks the invite");
      remove = new RemoveMemberUseCase({ transaction, clock }).execute({
        ...caller,
        membershipId,
      });
      remove.catch(() => undefined);
      await waitForAppLockWait("the removal behind the locked invite");
    } finally {
      release.resolve(true);
    }
    const results = await within(Promise.allSettled([cancel, remove]), "both finish");

    expect(results.filter((result) => result.status === "rejected")).toEqual([]);
    const events = await admin.$queryRaw<{ type: string }[]>`
      SELECT event_type AS type FROM outbox_events ORDER BY seq`;
    expect(events.map((row) => row.type)).toEqual([
      "membership.invite_cancelled",
      "membership.removed",
    ]);
  });
});
