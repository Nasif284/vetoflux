import { CONFIG_CHANGES_TOPIC } from "@vetoflux/events";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { EventRelayErrors } from "../../../../src/modules/event-relay/domain/errors/event-relay.errors.ts";
import { EventStream } from "../../../../src/modules/event-relay/domain/value-objects/event-stream.value-object.ts";
import { PrismaEventRelayTransaction } from "../../../../src/modules/event-relay/infrastructure/services/prisma/prisma-event-relay-transaction.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  rejectionOf,
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
  WORKSPACE_A,
} from "../../upstreams/upstreams-seed.ts";
import { insertOutboxRow } from "../outbox-seed.ts";

const A = EventStream.create(WorkspaceId.create(WORKSPACE_A), CONFIG_CHANGES_TOPIC);

describe("PrismaEventRelayTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let relay: PrismaClient;
  let transaction: PrismaEventRelayTransaction;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    relay = createPrismaClient(requireUrl(urls, "s4_relay"), { maxConnections: 4 });
    transaction = new PrismaEventRelayTransaction(relay, { timeoutMs: 10_000 });
  });

  afterAll(async () => {
    await Promise.all([admin.$disconnect(), relay.$disconnect()]);
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    await insertOutboxRow(admin, { id: rowId(1) });
  });

  function claim(): Promise<EventStream | null> {
    return transaction.run(({ outboxEvents }) => outboxEvents.claimNextStream({ skip: [] }));
  }

  async function unsentIds(): Promise<string[]> {
    const rows = await admin.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM outbox_events WHERE published_at IS NULL ORDER BY id`;
    return rows.map((row) => row.id);
  }

  it("commits the marks and returns what the work returns", async () => {
    const result = await transaction.run(async ({ outboxEvents }) => {
      await outboxEvents.markPublished([rowId(1)]);
      return "done";
    });

    expect(result).toBe("done");
    expect(await unsentIds()).toEqual([]);
  });

  it("rolls back every mark when the work throws, and rethrows the same error", async () => {
    const failure = new Error("boom");

    const error = await rejectionOf(
      transaction.run(async ({ outboxEvents }) => {
        await outboxEvents.markPublished([rowId(1)]);
        throw failure;
      }),
    );

    expect(error).toBe(failure);
    expect(await unsentIds()).toEqual([rowId(1)]);
  });

  it("releases the stream lock at the end, after a commit and after a throw", async () => {
    // The pool has several connections, so a lock left on one would hide the stream from another.
    expect((await claim())?.key).toBe(A.key);
    expect((await claim())?.key).toBe(A.key);
    await rejectionOf(
      transaction.run(async ({ outboxEvents }) => {
        await outboxEvents.claimNextStream({ skip: [] });
        throw new Error("boom");
      }),
    );

    expect((await claim())?.key).toBe(A.key);
  });

  it("gives up on work that never ends, undoes its marks and frees the stream", async () => {
    const short = new PrismaEventRelayTransaction(relay, { timeoutMs: 200 });

    const error = await rejectionOf(
      short.run(async ({ outboxEvents }) => {
        await outboxEvents.claimNextStream({ skip: [] });
        await outboxEvents.markPublished([rowId(1)]);
        await new Promise<never>(() => undefined);
      }),
    );

    expect(error).toMatchObject({ code: EventRelayErrors.transactionTimedOut().code });
    await expect.poll(async () => (await claim())?.key, { timeout: 10_000 }).toBe(A.key);
    expect(await unsentIds()).toEqual([rowId(1)]);
  });

  it("reads committed: a later statement sees rows another connection has stamped", async () => {
    const seen = await transaction.run(async ({ outboxEvents }) => {
      const before = await outboxEvents.loadUnsent(A, 50);
      await admin.$executeRaw`UPDATE outbox_events SET published_at = now()`;
      const after = await outboxEvents.loadUnsent(A, 50);
      return [before.length, after.length];
    });

    expect(seen).toEqual([1, 0]);
  });
});
