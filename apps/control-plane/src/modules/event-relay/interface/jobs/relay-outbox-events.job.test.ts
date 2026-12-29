import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapturedLogDestination } from "../../../../../test/fakes/shared/services/captured-log-destination.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IMeasureOutboxBacklogResult } from "../../application/ports/use-cases/measure-outbox-backlog.use-case.port.ts";
import type {
  IRelayOutboxEventsInput,
  RelayOutboxEventsResult,
} from "../../application/ports/use-cases/relay-outbox-events.use-case.port.ts";
import {
  RelayFailureReasons,
  type RelayFailureReason,
} from "../../domain/enums/relay-failure-reason.enum.ts";
import { EventStream } from "../../domain/value-objects/event-stream.value-object.ts";
import { RelayOutboxEventsJob } from "./relay-outbox-events.job.ts";

const INFO = 30;
const ERROR = 50;
const POLL_MS = 500;
const MAX_BACKOFF_MS = 30_000;
const MAX_STREAM_BACKOFF_MS = 300_000;
const EVENT_ID = "0193a5e0-7b1c-7d2e-8f3a-0000000000e1";
const PRIVATE_TEXT = "made-up-private-text";
const TOPIC = "vf.config-changes.v1";

const streamOf = (suffix: string): EventStream =>
  EventStream.create(WorkspaceId.create(`0193a5e0-7b1c-7d2e-8f3a-0000000000${suffix}`), TOPIC);
const A = streamOf("aa");
const B = streamOf("bb");
const C = streamOf("cc");
const NOTHING: RelayOutboxEventsResult = { outcome: "nothing_due" };

function handled(stream: EventStream, sent = 2): RelayOutboxEventsResult {
  return { outcome: "handled", stream, sent, waitedMs: sent > 0 ? 1_200 : null };
}

function failed(
  stream: EventStream,
  reason: RelayFailureReason = RelayFailureReasons.PAYLOAD_UNREADABLE,
  sent = 0,
): RelayOutboxEventsResult {
  return { outcome: "failed", stream, sent, eventId: EVENT_ID, reason, attempts: 4 };
}

class ScriptedRelay {
  readonly skips: string[][] = [];
  signal: AbortSignal | undefined;
  answer: (skip: string[]) => RelayOutboxEventsResult | Promise<RelayOutboxEventsResult> = () =>
    NOTHING;

  async execute(input: IRelayOutboxEventsInput): Promise<RelayOutboxEventsResult> {
    const skip = input.skip.map((stream) => stream.key);
    this.skips.push(skip);
    this.signal = input.signal;
    return this.answer(skip);
  }

  answersInOrder(...results: RelayOutboxEventsResult[]): void {
    this.answer = () => results.shift() ?? NOTHING;
  }
}

class ScriptedBacklog {
  runs = 0;
  answer: () => Promise<IMeasureOutboxBacklogResult> = () =>
    Promise.resolve({ pending: 0, oldestUnsentAgeMs: null });

  execute(): Promise<IMeasureOutboxBacklogResult> {
    this.runs += 1;
    return this.answer();
  }
}

describe("RelayOutboxEventsJob", () => {
  let relay: ScriptedRelay;
  let backlog: ScriptedBacklog;
  let destination: CapturedLogDestination;
  let job: RelayOutboxEventsJob;

  const advance = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  const logged = (level: number): Record<string, unknown>[] =>
    destination.entries().filter((entry) => entry["level"] === level);
  const waitsBetween = (times: number[]): number[] =>
    times.slice(1).map((time, index) => time - (times[index] ?? 0));

  beforeEach(() => {
    vi.useFakeTimers();
    relay = new ScriptedRelay();
    backlog = new ScriptedBacklog();
    destination = new CapturedLogDestination();
    job = new RelayOutboxEventsJob({
      relayOutboxEvents: relay,
      measureOutboxBacklog: backlog,
      logger: createLogger({ service: "outbox-relay-test", level: "info", destination }),
      settings: {
        pollIntervalMs: POLL_MS,
        maxBackoffMs: MAX_BACKOFF_MS,
        maxStreamBackoffMs: MAX_STREAM_BACKOFF_MS,
      },
    });
  });

  afterEach(async () => {
    await job.stop();
    vi.useRealTimers();
  });

  it("throws when started twice", () => {
    job.start();

    expect(() => {
      job.start();
    }).toThrow("already started");
  });

  it("stop waits for the event being sent", async () => {
    let finish: (result: RelayOutboxEventsResult) => void = () => undefined;
    relay.answer = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    job.start();
    await advance(0);
    let stopped = false;
    const stopping = job.stop().then(() => {
      stopped = true;
    });
    await advance(POLL_MS);
    expect(stopped).toBe(false);
    expect(relay.signal?.aborted).toBe(true);

    finish(handled(A));
    await stopping;

    expect(relay.skips).toHaveLength(1);
  });

  it("runs again at once after handled, and polls after nothing_due", async () => {
    relay.answersInOrder(handled(A), handled(B));
    job.start();
    await advance(0);
    // Streams that just had a turn wait for the others, so one more run asks whether they have more.
    expect(relay.skips).toEqual([[], [A.key], [A.key, B.key], []]);

    await advance(POLL_MS - 1);
    expect(relay.skips).toHaveLength(4);
    await advance(1);
    expect(relay.skips).toHaveLength(5);
  });

  it("a workspace with a long backlog does not hold back the others", async () => {
    const order: string[] = [];
    let waitingB = 1;
    relay.answer = (skip) => {
      if (!skip.includes(A.key) && order.length < 6) {
        order.push("A");
        return handled(A);
      }
      if (waitingB > 0) {
        waitingB -= 1;
        order.push("B");
        return handled(B);
      }
      return NOTHING;
    };
    job.start();
    await advance(0);

    expect(order).toEqual(["A", "B", "A", "A", "A", "A"]);
  });

  it("starts a stream's wait over when it made progress before failing", async () => {
    const attempts: number[] = [];
    relay.answer = (skip) => {
      if (skip.includes(A.key)) {
        return NOTHING;
      }
      attempts.push(performance.now());
      return failed(A, RelayFailureReasons.KAFKA_REJECTED, attempts.length === 4 ? 3 : 0);
    };
    job.start();

    await advance(10_000);

    expect(waitsBetween(attempts).slice(0, 5)).toEqual([500, 1_000, 2_000, 500, 1_000]);
  });

  it("backs off only the failing stream, up to 5 min, for a poison event", async () => {
    const attempts: number[] = [];
    let handledB = 0;
    const started = performance.now();
    relay.answer = (skip) => {
      if (!skip.includes(A.key)) {
        attempts.push(performance.now() - started);
        return failed(A);
      }
      if (skip.includes(B.key)) {
        return NOTHING;
      }
      handledB += 1;
      return handledB % 2 === 1 ? handled(B) : NOTHING;
    };
    job.start();
    await advance(0);
    expect(relay.skips[1]).toEqual([A.key]);

    await advance(1_200_000);

    expect(waitsBetween(attempts).slice(0, 12)).toEqual([
      500, 1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 256_000, 300_000, 300_000,
    ]);
    expect(handledB).toBeGreaterThan(1_000);
  });

  it("starts a stream over at 500 ms once it was handled", async () => {
    relay.answersInOrder(failed(A), NOTHING, failed(A), NOTHING, NOTHING, handled(A), failed(A));
    job.start();

    await advance(1_500);
    expect(relay.skips.at(-1)).toEqual([A.key]);
    await advance(POLL_MS);

    expect(relay.skips.at(-1)).toEqual([]);
  });

  it("pauses the whole loop, doubling to 30 s, when Kafka is unavailable", async () => {
    const attempts: number[] = [];
    const started = performance.now();
    relay.answer = (skip) => {
      if (skip.includes(A.key)) {
        return NOTHING;
      }
      attempts.push(performance.now() - started);
      return failed(A, RelayFailureReasons.KAFKA_UNAVAILABLE);
    };
    job.start();

    await advance(100_000);

    expect(waitsBetween(attempts).slice(0, 8)).toEqual([
      500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
    ]);
  });

  it.each([
    RelayFailureReasons.KAFKA_TIMEOUT,
    RelayFailureReasons.NOT_AUTHORIZED,
    RelayFailureReasons.BROKER_NOT_LOCAL,
  ])("pauses the whole loop for %s", async (reason) => {
    relay.answersInOrder(failed(A, reason));
    job.start();
    await advance(POLL_MS - 1);
    expect(relay.skips).toHaveLength(1);

    await advance(1);

    expect(relay.skips[1]).toEqual([A.key]);
  });

  it.each([
    RelayFailureReasons.TOPIC_MISSING,
    RelayFailureReasons.TOPIC_NOT_AUTHORIZED,
    RelayFailureReasons.MESSAGE_TOO_LARGE,
    RelayFailureReasons.KAFKA_REJECTED,
    RelayFailureReasons.UNKNOWN_TOPIC,
  ])("goes on at once after %s, which concerns one stream", async (reason) => {
    relay.answersInOrder(failed(A, reason));
    job.start();
    await advance(0);

    expect(relay.skips).toEqual([[], [A.key]]);
  });

  it("releases a stream skipped for an outage once nothing else is due, and runs at once", async () => {
    relay.answersInOrder(failed(A, RelayFailureReasons.KAFKA_UNAVAILABLE));
    job.start();
    await advance(0);
    expect(relay.skips).toEqual([[]]);

    await advance(POLL_MS);

    expect(relay.skips).toEqual([[], [A.key], []]);
  });

  it("two streams failing broker-wide do not starve a third healthy one", async () => {
    let waitingB = 3;
    let handledB = 0;
    relay.answer = (skip) => {
      const failing = [A, C].find((stream) => !skip.includes(stream.key));
      if (failing !== undefined) {
        return failed(failing, RelayFailureReasons.KAFKA_TIMEOUT);
      }
      if (waitingB === 0) {
        return NOTHING;
      }
      waitingB -= 1;
      handledB += 1;
      return handled(B);
    };
    job.start();

    // A fails, 500 ms pause, C fails, 1 s pause, then B's turn.
    await advance(3 * POLL_MS);

    expect(handledB).toBe(3);
    expect(relay.skips[2]).toEqual(expect.arrayContaining([A.key, C.key]));
  });

  it("starts the outage pause over at 500 ms after a handled run", async () => {
    relay.answersInOrder(
      failed(A, RelayFailureReasons.KAFKA_UNAVAILABLE),
      handled(B),
      failed(C, RelayFailureReasons.KAFKA_UNAVAILABLE),
    );
    job.start();
    // Runs: the failure, then after the pause B and the second failure at once.
    await advance(POLL_MS);
    expect(relay.skips).toHaveLength(3);

    await advance(POLL_MS - 1);
    expect(relay.skips).toHaveLength(3);
    await advance(1);

    // The fourth run finds nothing else due, so every stream gets its turn again at once.
    expect(relay.skips.slice(3)).toEqual([[A.key, B.key, C.key], []]);
  });

  it("pauses the whole loop, longer each time, when a run throws", async () => {
    relay.answer = () => Promise.reject(new Error(PRIVATE_TEXT));
    job.start();
    await advance(POLL_MS);
    expect(relay.skips).toHaveLength(2);
    await advance(2 * POLL_MS - 1);
    expect(relay.skips).toHaveLength(2);
    await advance(1);

    expect(relay.skips).toHaveLength(3);
    expect(logged(ERROR)[0]).toMatchObject({ error_code: "Error" });
  });

  it("stop() does not wait for a pause to end", async () => {
    relay.answersInOrder(failed(A, RelayFailureReasons.KAFKA_UNAVAILABLE));
    job.start();
    await advance(0);

    await job.stop();

    expect(relay.skips).toHaveLength(1);
  });

  describe("backlog", () => {
    it("is measured at the start and then at most every 10 s", async () => {
      job.start();
      await advance(9_999);
      expect(backlog.runs).toBe(1);

      await advance(1);

      expect(backlog.runs).toBe(2);
    });

    it("logs an error with the oldest unsent age at most every 30 s", async () => {
      backlog.answer = () => Promise.resolve({ pending: 3, oldestUnsentAgeMs: 10_001 });
      job.start();
      await advance(29_999);
      expect(logged(ERROR)).toEqual([
        expect.objectContaining({ pending: 3, oldest_unsent_age_ms: 10_001 }),
      ]);

      await advance(1);

      expect(logged(ERROR)).toHaveLength(2);
    });

    it("logs nothing for an event that has waited 10 s or less", async () => {
      backlog.answer = () => Promise.resolve({ pending: 1, oldestUnsentAgeMs: 10_000 });
      job.start();
      await advance(POLL_MS);

      expect(destination.entries()).toEqual([]);
    });

    it("keeps relaying when the measurement fails", async () => {
      backlog.answer = () => Promise.reject(new Error(PRIVATE_TEXT));
      job.start();
      await advance(0);

      expect(relay.skips).toHaveLength(1);
      expect(logged(ERROR)).toEqual([expect.objectContaining({ error_code: "Error" })]);
      expect(destination.lines().join()).not.toContain(PRIVATE_TEXT);
    });
  });

  describe("logging", () => {
    it("logs each failure by event, workspace, topic, reason, attempts and sent", async () => {
      relay.answersInOrder(failed(A, RelayFailureReasons.MESSAGE_TOO_LARGE, 1));
      job.start();
      await advance(0);

      expect(logged(ERROR)).toEqual([
        expect.objectContaining({
          event_id: EVENT_ID,
          workspace_id: A.workspaceId.value,
          topic: TOPIC,
          reason: RelayFailureReasons.MESSAGE_TOO_LARGE,
          attempts: 4,
          sent: 1,
        }),
      ]);
    });

    it("logs a sent batch with its count and wait, and nothing for an empty one", async () => {
      relay.answersInOrder(handled(A), handled(B, 0));
      job.start();
      await advance(0);

      expect(destination.entries()).toEqual([
        expect.objectContaining({
          level: INFO,
          workspace_id: A.workspaceId.value,
          topic: TOPIC,
          sent: 2,
          waited_ms: 1_200,
        }),
      ]);
    });

    it("never logs a payload or the text of a Kafka error", async () => {
      // Extra fields on a result must not reach the log: the job picks the fields it logs.
      const extra = { payload: PRIVATE_TEXT, error: new Error(PRIVATE_TEXT) };
      const results = [
        { ...handled(A), ...extra },
        { ...failed(B), ...extra },
      ];
      relay.answer = () => {
        const next = results.shift();
        if (next !== undefined) {
          return next;
        }
        throw new Error(PRIVATE_TEXT);
      };
      job.start();

      await advance(POLL_MS);

      expect(logged(ERROR).length).toBeGreaterThan(1);
      const text = destination.lines().join();
      expect(text).not.toContain(PRIVATE_TEXT);
      expect(text).not.toContain("stack");
    });

    it("logs nothing while idle", async () => {
      job.start();
      await advance(10 * POLL_MS);

      expect(destination.entries()).toEqual([]);
    });
  });
});
