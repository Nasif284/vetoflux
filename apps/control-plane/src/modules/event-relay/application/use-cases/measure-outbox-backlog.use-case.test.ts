import { describe, expect, it } from "vitest";
import { InMemoryOutboxEventRepository } from "../../../../../test/fakes/event-relay/repositories/in-memory-outbox-event.repository.ts";
import { InMemoryEventRelayTransaction } from "../../../../../test/fakes/event-relay/services/in-memory-event-relay-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { EventStream } from "../../domain/value-objects/event-stream.value-object.ts";
import { MeasureOutboxBacklogUseCase } from "./measure-outbox-backlog.use-case.ts";

const NOW = new Date("2026-12-29T10:00:00Z");
const STREAM = EventStream.create(
  WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001"),
  "vf.config-changes.v1",
);

function setup() {
  const outboxEvents = new InMemoryOutboxEventRepository();
  const transaction = new InMemoryEventRelayTransaction(outboxEvents);
  const measure = new MeasureOutboxBacklogUseCase({ transaction, clock: new FixedClock(NOW) });

  function addAged(ageMs: number): string {
    return outboxEvents.add({ stream: STREAM, createdAt: new Date(NOW.getTime() - ageMs) }).id;
  }

  return { outboxEvents, measure, addAged };
}

describe("MeasureOutboxBacklog", () => {
  it("answers no age when nothing is unsent", async () => {
    const { outboxEvents, measure, addAged } = setup();
    await outboxEvents.markPublished([addAged(60_000)]);

    await expect(measure.execute()).resolves.toEqual({ pending: 0, oldestUnsentAgeMs: null });
  });

  it("counts the unsent events and gives the age of the oldest of them", async () => {
    const { outboxEvents, measure, addAged } = setup();
    await outboxEvents.markPublished([addAged(60_000)]);
    addAged(2000);
    addAged(15_000);

    await expect(measure.execute()).resolves.toEqual({ pending: 2, oldestUnsentAgeMs: 15_000 });
  });

  it("never gives a negative age when the database clock is ahead", async () => {
    const { measure, addAged } = setup();
    addAged(-3000);

    await expect(measure.execute()).resolves.toEqual({ pending: 1, oldestUnsentAgeMs: 0 });
  });
});
