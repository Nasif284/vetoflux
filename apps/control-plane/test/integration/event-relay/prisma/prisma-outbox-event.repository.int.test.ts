import { CONFIG_CHANGES_TOPIC, TOOL_CHANGES_TOPIC } from "@vetoflux/events";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { RelayFailureReasons } from "../../../../src/modules/event-relay/domain/enums/relay-failure-reason.enum.ts";
import { EventRelayErrors } from "../../../../src/modules/event-relay/domain/errors/event-relay.errors.ts";
import { EventStream } from "../../../../src/modules/event-relay/domain/value-objects/event-stream.value-object.ts";
import { PrismaOutboxEventRepository } from "../../../../src/modules/event-relay/infrastructure/repositories/prisma-outbox-event.repository.ts";
import { PrismaEventRelayTransaction } from "../../../../src/modules/event-relay/infrastructure/services/prisma/prisma-event-relay-transaction.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  rejectionOf,
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../../upstreams/upstreams-seed.ts";
import { insertOutboxRow } from "../outbox-seed.ts";

const A = EventStream.create(WorkspaceId.create(WORKSPACE_A), CONFIG_CHANGES_TOPIC);
const A_TOOLS = EventStream.create(WorkspaceId.create(WORKSPACE_A), TOOL_CHANGES_TOPIC);
const B = EventStream.create(WorkspaceId.create(WORKSPACE_B), CONFIG_CHANGES_TOPIC);

interface IStoredRow {
  id: string;
  sent: boolean;
  attempts: number;
  lastError: string | null;
}

function refusalNotPending(): { code: string; message: string } {
  const { code, message } = EventRelayErrors.eventNotPending();
  return { code, message };
}

describe("PrismaOutboxEventRepository", () => {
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
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function claimKey(skip: readonly EventStream[] = []): Promise<string | null> {
    const stream = await transaction.run(({ outboxEvents }) =>
      outboxEvents.claimNextStream({ skip }),
    );
    return stream?.key ?? null;
  }

  /** Claims, then keeps the transaction open until `release` is called. */
  function holdClaim(): { claimed: Promise<string | null>; release: () => Promise<void> } {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let report: (key: string | null) => void = () => undefined;
    const claimed = new Promise<string | null>((resolve) => {
      report = resolve;
    });
    const finished = transaction.run(async ({ outboxEvents }) => {
      report((await outboxEvents.claimNextStream({ skip: [] }))?.key ?? null);
      await gate;
    });
    return {
      // Racing the transaction surfaces its error instead of waiting for a claim that never comes.
      claimed: Promise.race([claimed, finished.then(() => claimed)]),
      release: async () => {
        open();
        await finished;
      },
    };
  }

  function storedRows(): Promise<IStoredRow[]> {
    return admin.$queryRaw<IStoredRow[]>`
      SELECT id::text AS id, published_at IS NOT NULL AS sent, attempts, last_error AS "lastError"
      FROM outbox_events ORDER BY id`;
  }

  describe("claimNextStream", () => {
    it("returns null when nothing is unsent", async () => {
      await insertOutboxRow(admin, { id: rowId(1), sentDaysAgo: 0 });

      expect(await claimKey()).toBeNull();
    });

    it("claims the stream with the lowest unsent seq, whatever created_at says", async () => {
      await insertOutboxRow(admin, { id: rowId(1), sentDaysAgo: 0 });
      await insertOutboxRow(admin, {
        id: rowId(2),
        workspaceId: WORKSPACE_B,
        createdAt: "2026-12-29T10:00:00Z",
      });
      await insertOutboxRow(admin, { id: rowId(3), createdAt: "2026-12-29T08:00:00Z" });

      expect(await claimKey()).toBe(B.key);
    });

    it("leaves out the skipped streams", async () => {
      await insertOutboxRow(admin, { id: rowId(1) });
      await insertOutboxRow(admin, { id: rowId(2), workspaceId: WORKSPACE_B });

      expect(await claimKey([A])).toBe(B.key);
      expect(await claimKey([B])).toBe(A.key);
      expect(await claimKey([A, B])).toBeNull();
    });

    it("finds a free stream behind twenty skipped ones", async () => {
      const streams: EventStream[] = [];
      for (let n = 1; n <= 21; n += 1) {
        await insertOutboxRow(admin, { id: rowId(n), workspaceId: rowId(500 + n) });
        streams.push(EventStream.create(WorkspaceId.create(rowId(500 + n)), CONFIG_CHANGES_TOPIC));
      }

      expect(await claimKey(streams.slice(0, 20))).toBe(streams[20]?.key);
    });

    it("passes over a stream another connection holds", async () => {
      await insertOutboxRow(admin, { id: rowId(1) });
      await insertOutboxRow(admin, { id: rowId(2), workspaceId: WORKSPACE_B });
      const first = holdClaim();
      expect(await first.claimed).toBe(A.key);

      const second = await claimKey();
      const none = await claimKey([B]);
      await first.release();

      expect(second).toBe(B.key);
      expect(none).toBeNull();
      expect(await claimKey()).toBe(A.key);
    });

    it("treats two topics of one workspace as two streams", async () => {
      await insertOutboxRow(admin, { id: rowId(1) });
      await insertOutboxRow(admin, { id: rowId(2), topic: TOOL_CHANGES_TOPIC });
      const first = holdClaim();
      expect(await first.claimed).toBe(A.key);

      const second = await claimKey();
      await first.release();

      expect(second).toBe(A_TOOLS.key);
    });

    it("reads a few rows, not the whole backlog", async () => {
      await insertOutboxRow(admin, { id: rowId(1), workspaceId: WORKSPACE_B });
      await admin.$executeRaw`
        INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload)
        SELECT gen_random_uuid(), ${WORKSPACE_A}::uuid, ${CONFIG_CHANGES_TOPIC}, 'key.revoked', 1,
               decode('00', 'hex')
        FROM generate_series(1, 5000)`;
      await admin.$executeRaw`ANALYZE outbox_events`;

      const { stream, rowsRead } = await relay.$transaction(async (tx) => {
        const rowsReadSoFar = async (): Promise<number> => {
          const rows = await tx.$queryRaw<{ n: bigint }[]>`
            SELECT seq_tup_read + idx_tup_fetch AS n
            FROM pg_stat_xact_user_tables WHERE relname = 'outbox_events'`;
          return Number(rows[0]?.n);
        };
        // The counter can still hold reads of earlier transactions on this connection.
        const before = await rowsReadSoFar();
        const claimed = await new PrismaOutboxEventRepository(tx).claimNextStream({ skip: [B] });
        return { stream: claimed, rowsRead: (await rowsReadSoFar()) - before };
      });

      expect(stream?.key).toBe(A.key);
      expect(rowsRead).toBeGreaterThan(0);
      expect(rowsRead).toBeLessThan(50);
    });

    it("still lists a stream of an unknown topic", async () => {
      await insertOutboxRow(admin, { id: rowId(1), topic: "vf.unknown.v1" });

      expect(await claimKey()).toBe(`vf.unknown.v1:${WORKSPACE_A}`);
    });
  });

  describe("loadUnsent", () => {
    it("returns the stream's unsent events in seq order, up to the limit", async () => {
      await insertOutboxRow(admin, { id: rowId(9), sentDaysAgo: 0 });
      await insertOutboxRow(admin, {
        id: rowId(3),
        eventType: "key.created",
        schemaVersion: 2,
        payload: new Uint8Array([7, 8, 9]),
        createdAt: "2026-12-29T10:00:00Z",
        attempts: 4,
      });
      await insertOutboxRow(admin, { id: rowId(2), workspaceId: WORKSPACE_B });
      await insertOutboxRow(admin, { id: rowId(4), topic: TOOL_CHANGES_TOPIC });
      await insertOutboxRow(admin, { id: rowId(1), createdAt: "2026-12-29T08:00:00Z" });
      await insertOutboxRow(admin, { id: rowId(5) });

      const events = await transaction.run(({ outboxEvents }) => outboxEvents.loadUnsent(A, 2));

      expect(events.map((event) => event.id)).toEqual([rowId(3), rowId(1)]);
      const [first] = events;
      expect(first?.stream.key).toBe(A.key);
      expect(first?.eventType).toBe("key.created");
      expect(first?.schemaVersion).toBe(2);
      expect(Array.from(first?.payload ?? [])).toEqual([7, 8, 9]);
      expect(first?.createdAt).toEqual(new Date("2026-12-29T10:00:00Z"));
      expect(first?.attempts).toBe(4);
    });
  });

  describe("markPublished", () => {
    it("stamps only the given events, with the database clock", async () => {
      await insertOutboxRow(admin, { id: rowId(1) });
      await insertOutboxRow(admin, { id: rowId(2) });
      const [before] = await admin.$queryRaw<{ at: string }[]>`
        SELECT clock_timestamp()::text AS at`;
      // A wrong process clock: a stamp taken from it would fall far outside the range below.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2001-01-01T00:00:00Z"));

      await transaction.run(({ outboxEvents }) => outboxEvents.markPublished([rowId(1)]));
      vi.useRealTimers();

      const rows = await admin.$queryRaw<{ id: string; inRange: boolean | null }[]>`
        SELECT id::text AS id,
               published_at BETWEEN ${before?.at}::timestamptz AND clock_timestamp() AS "inRange"
        FROM outbox_events ORDER BY id`;
      expect(rows).toEqual([
        { id: rowId(1), inRange: true },
        { id: rowId(2), inRange: null },
      ]);
    });

    it("throws eventNotPending for an already sent event, and marks nothing", async () => {
      await insertOutboxRow(admin, { id: rowId(1) });
      await insertOutboxRow(admin, { id: rowId(2), sentDaysAgo: 1 });

      const error = await rejectionOf(
        transaction.run(({ outboxEvents }) => outboxEvents.markPublished([rowId(1), rowId(2)])),
      );

      expect(error).toMatchObject(refusalNotPending());
      expect((await storedRows()).map((row) => row.sent)).toEqual([false, true]);
    });
  });

  describe("recordFailure", () => {
    it("adds one attempt and the reason to that event only", async () => {
      await insertOutboxRow(admin, { id: rowId(1), attempts: 3 });
      await insertOutboxRow(admin, { id: rowId(2) });

      await transaction.run(({ outboxEvents }) =>
        outboxEvents.recordFailure(rowId(1), RelayFailureReasons.KAFKA_TIMEOUT),
      );

      expect(await storedRows()).toEqual([
        { id: rowId(1), sent: false, attempts: 4, lastError: RelayFailureReasons.KAFKA_TIMEOUT },
        { id: rowId(2), sent: false, attempts: 0, lastError: null },
      ]);
    });

    it("throws eventNotPending for an already sent event and changes nothing", async () => {
      await insertOutboxRow(admin, { id: rowId(1), sentDaysAgo: 1 });

      const error = await rejectionOf(
        transaction.run(({ outboxEvents }) =>
          outboxEvents.recordFailure(rowId(1), RelayFailureReasons.KAFKA_TIMEOUT),
        ),
      );

      expect(error).toMatchObject(refusalNotPending());
      expect(await storedRows()).toEqual([
        { id: rowId(1), sent: true, attempts: 0, lastError: null },
      ]);
    });
  });

  describe("backlog", () => {
    const backlog = () => transaction.run(({ outboxEvents }) => outboxEvents.backlog());

    it("is empty when every event has been sent", async () => {
      await insertOutboxRow(admin, { id: rowId(1), sentDaysAgo: 0 });

      expect(await backlog()).toEqual({ pending: 0, oldestCreatedAt: null });
    });

    it("counts the unsent events of every stream and gives the oldest creation time", async () => {
      await insertOutboxRow(admin, {
        id: rowId(1),
        sentDaysAgo: 0,
        createdAt: "2026-12-29T07:00:00Z",
      });
      await insertOutboxRow(admin, { id: rowId(2), createdAt: "2026-12-29T09:00:00Z" });
      await insertOutboxRow(admin, {
        id: rowId(3),
        workspaceId: WORKSPACE_B,
        createdAt: "2026-12-29T08:00:00Z",
      });

      expect(await backlog()).toEqual({
        pending: 2,
        oldestCreatedAt: new Date("2026-12-29T08:00:00Z"),
      });
    });
  });
});
