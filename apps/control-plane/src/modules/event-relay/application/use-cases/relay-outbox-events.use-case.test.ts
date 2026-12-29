import { describe, expect, it } from "vitest";
import { InMemoryOutboxEventRepository } from "../../../../../test/fakes/event-relay/repositories/in-memory-outbox-event.repository.ts";
import { FakeEnvelopeEncoder } from "../../../../../test/fakes/event-relay/services/fake-envelope-encoder.ts";
import { InMemoryEventRelayTransaction } from "../../../../../test/fakes/event-relay/services/in-memory-event-relay-transaction.ts";
import { RecordingEventPublisher } from "../../../../../test/fakes/event-relay/services/recording-event-publisher.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { EventRelayErrors } from "../../domain/errors/event-relay.errors.ts";
import { EventStream } from "../../domain/value-objects/event-stream.value-object.ts";
import { RelayOutboxEventsUseCase } from "./relay-outbox-events.use-case.ts";

const NOW = new Date("2026-12-29T10:00:00Z");
const STREAM = EventStream.create(
  WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001"),
  "vf.config-changes.v1",
);
const OTHER_STREAM = EventStream.create(
  WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000002"),
  "vf.config-changes.v1",
);

function setup(settings: { maxEvents?: number; sendBudgetMs?: number } = {}) {
  const outboxEvents = new InMemoryOutboxEventRepository();
  const transaction = new InMemoryEventRelayTransaction(outboxEvents);
  const encoder = new FakeEnvelopeEncoder();
  const publisher = new RecordingEventPublisher();
  const clock = new FixedClock(NOW);
  const relay = new RelayOutboxEventsUseCase({
    transaction,
    encoder,
    publisher,
    clock,
    maxEvents: settings.maxEvents ?? 50,
    sendBudgetMs: settings.sendBudgetMs ?? 5000,
  });

  function addEvents(count: number, stream: EventStream = STREAM): string[] {
    return Array.from({ length: count }, () => outboxEvents.add({ stream, createdAt: NOW }).id);
  }

  function sentFlags(ids: string[]): boolean[] {
    return ids.map((id) => outboxEvents.row(id).publishedAt !== null);
  }

  return { outboxEvents, encoder, publisher, clock, relay, addEvents, sentFlags };
}

/** Lets every pending promise step run. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe("RelayOutboxEvents", () => {
  it("stops at the first failed event and does not send the ones after it", async () => {
    const { publisher, relay, addEvents, sentFlags } = setup();
    const ids = addEvents(3);
    publisher.failAt(2, "kafka_timeout");

    const result = await relay.execute({ skip: [] });

    expect(publisher.attemptedIds).toEqual(ids.slice(0, 2));
    expect(sentFlags(ids)).toEqual([true, false, false]);
    expect(result).toEqual({
      outcome: "failed",
      stream: STREAM,
      sent: 1,
      eventId: ids[1],
      reason: "kafka_timeout",
      attempts: 1,
    });
  });

  it("stamps the events acknowledged before a failure, and only those", async () => {
    const { publisher, relay, addEvents, sentFlags } = setup();
    const ids = addEvents(4);
    publisher.failAt(3, "kafka_unavailable");

    await relay.execute({ skip: [] });

    expect(publisher.acknowledgedIds).toEqual(ids.slice(0, 2));
    expect(sentFlags(ids)).toEqual([true, true, false, false]);
  });

  it("an event that fails to encode is never sent and stops its stream", async () => {
    const { encoder, publisher, outboxEvents, relay, addEvents, sentFlags } = setup();
    const ids = addEvents(3);
    const bad = ids[1] ?? "";
    encoder.failFor(bad, "payload_unreadable");

    const result = await relay.execute({ skip: [] });

    expect(publisher.attemptedIds).toEqual([ids[0]]);
    expect(sentFlags(ids)).toEqual([true, false, false]);
    expect(outboxEvents.row(bad).lastError).toBe("payload_unreadable");
    expect(result).toMatchObject({
      outcome: "failed",
      sent: 1,
      eventId: bad,
      reason: "payload_unreadable",
    });
  });

  it("records the reason and adds one attempt on the failed event only", async () => {
    const { publisher, outboxEvents, relay, addEvents } = setup();
    const ids = addEvents(3);
    publisher.failAt(2, "message_too_large");

    await relay.execute({ skip: [] });

    expect(ids.map((id) => outboxEvents.row(id).attempts)).toEqual([0, 1, 0]);
    expect(ids.map((id) => outboxEvents.row(id).lastError)).toEqual([
      null,
      "message_too_large",
      null,
    ]);
  });

  it("never gives up: an event with 1000 attempts is still sent", async () => {
    const { outboxEvents, publisher, relay, sentFlags } = setup();
    const { id } = outboxEvents.add({ stream: STREAM, createdAt: NOW, attempts: 1000 });

    const result = await relay.execute({ skip: [] });

    expect(publisher.acknowledgedIds).toEqual([id]);
    expect(sentFlags([id])).toEqual([true]);
    expect(result).toMatchObject({ outcome: "handled", sent: 1 });
  });

  it("sends the next event only after the previous one is acknowledged", async () => {
    const { publisher, relay, addEvents } = setup();
    const ids = addEvents(3);
    const acknowledge = publisher.holdNext();

    const running = relay.execute({ skip: [] });
    await settle();

    expect(publisher.attemptedIds).toEqual([ids[0]]);

    acknowledge();
    await running;

    expect(publisher.attemptedIds).toEqual(ids);
  });

  it("takes no new event once the time budget is used", async () => {
    const { publisher, clock, relay, addEvents, sentFlags } = setup({ sendBudgetMs: 5000 });
    const ids = addEvents(4);
    publisher.onPublish = () => {
      clock.advanceSeconds(2.5);
    };

    const result = await relay.execute({ skip: [] });

    // The third event would start exactly when the budget ends.
    expect(publisher.attemptedIds).toEqual(ids.slice(0, 2));
    expect(sentFlags(ids)).toEqual([true, true, false, false]);
    expect(result).toMatchObject({ outcome: "handled", sent: 2 });
  });

  it("starts the time budget after the claim, so a slow claim does not use it up", async () => {
    const { outboxEvents, publisher, clock, relay, addEvents } = setup({ sendBudgetMs: 5000 });
    const ids = addEvents(2);
    outboxEvents.afterNextClaim(() => {
      clock.advanceSeconds(6);
    });

    const result = await relay.execute({ skip: [] });

    expect(publisher.acknowledgedIds).toEqual(ids);
    expect(result).toMatchObject({ outcome: "handled", sent: 2 });
  });

  it("stopping finishes and stamps the event being sent and starts no other", async () => {
    const { publisher, relay, addEvents, sentFlags } = setup();
    const ids = addEvents(3);
    const stopping = new AbortController();
    publisher.onPublish = () => {
      stopping.abort();
    };

    const result = await relay.execute({ skip: [], signal: stopping.signal });

    expect(publisher.attemptedIds).toEqual(ids.slice(0, 1));
    expect(sentFlags(ids)).toEqual([true, false, false]);
    expect(result).toMatchObject({ outcome: "handled", sent: 1 });
  });

  it("does not claim a stream in the skip list", async () => {
    const { publisher, relay, addEvents } = setup();
    addEvents(1, STREAM);
    const other = addEvents(1, OTHER_STREAM);

    const result = await relay.execute({ skip: [STREAM] });

    expect(publisher.attemptedIds).toEqual(other);
    expect(result).toMatchObject({ outcome: "handled", stream: OTHER_STREAM });
  });

  it("answers handled when another relay already sent the claimed rows", async () => {
    const { outboxEvents, publisher, relay, addEvents } = setup();
    addEvents(2);
    outboxEvents.afterNextClaim(() => {
      outboxEvents.publishElsewhere(STREAM);
    });

    const result = await relay.execute({ skip: [] });

    expect(result).toEqual({ outcome: "handled", stream: STREAM, sent: 0, waitedMs: null });
    expect(publisher.attemptedIds).toEqual([]);
  });

  it("answers nothing_due when every stream with events is skipped or locked", async () => {
    const { outboxEvents, publisher, relay, addEvents } = setup();
    addEvents(1, STREAM);
    addEvents(1, OTHER_STREAM);
    outboxEvents.lockElsewhere(OTHER_STREAM);

    const result = await relay.execute({ skip: [STREAM] });

    expect(result).toEqual({ outcome: "nothing_due" });
    expect(publisher.attemptedIds).toEqual([]);
  });

  it.each(["markPublished", "recordFailure"] as const)(
    "leaves every event unsent when %s fails after a send",
    async (step) => {
      const { outboxEvents, publisher, relay, addEvents, sentFlags } = setup();
      const ids = addEvents(2);
      publisher.failAt(2, "kafka_timeout");
      if (step === "markPublished") {
        outboxEvents.failNextMarkPublished(new Error("db down"));
      } else {
        outboxEvents.failNextRecordFailure(new Error("db down"));
      }

      await expect(relay.execute({ skip: [] })).rejects.toThrow("db down");

      expect(publisher.acknowledgedIds).toEqual([ids[0]]);
      expect(sentFlags(ids)).toEqual([false, false]);
      expect(ids.map((id) => outboxEvents.row(id).attempts)).toEqual([0, 0]);
    },
  );

  it("reports how long the first sent event had waited", async () => {
    const { outboxEvents, relay } = setup();
    outboxEvents.add({ stream: STREAM, createdAt: new Date(NOW.getTime() - 3000) });
    outboxEvents.add({ stream: STREAM, createdAt: new Date(NOW.getTime() - 1000) });

    const result = await relay.execute({ skip: [] });

    expect(result).toEqual({ outcome: "handled", stream: STREAM, sent: 2, waitedMs: 3000 });
  });

  it("never reports a negative wait when the database clock is ahead", async () => {
    const { outboxEvents, relay } = setup();
    outboxEvents.add({ stream: STREAM, createdAt: new Date(NOW.getTime() + 3000) });

    const result = await relay.execute({ skip: [] });

    expect(result).toMatchObject({ outcome: "handled", waitedMs: 0 });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses a batch size of %s",
    (maxEvents) => {
      expect(() => setup({ maxEvents })).toThrow(EventRelayErrors.batchSizeInvalid().message);
    },
  );

  it("loads no more than the batch size", async () => {
    const { outboxEvents, relay, addEvents, sentFlags } = setup({ maxEvents: 2 });
    const ids = addEvents(3);

    const result = await relay.execute({ skip: [] });

    expect(outboxEvents.loadLimits).toEqual([2]);
    expect(sentFlags(ids)).toEqual([true, true, false]);
    expect(result).toMatchObject({ outcome: "handled", sent: 2 });
  });
});
