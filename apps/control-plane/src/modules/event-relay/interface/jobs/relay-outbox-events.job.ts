import type { Logger } from "@vetoflux/logger";
import { errorCodeOf } from "../../../../shared/interface/jobs/error-code.ts";
import type {
  IMeasureOutboxBacklog,
  IMeasureOutboxBacklogResult,
} from "../../application/ports/use-cases/measure-outbox-backlog.use-case.port.ts";
import type {
  IFailedRelay,
  IRelayedEvents,
  IRelayOutboxEvents,
  RelayOutboxEventsResult,
} from "../../application/ports/use-cases/relay-outbox-events.use-case.port.ts";
import { isBrokerWide } from "../../domain/enums/relay-failure-reason.enum.ts";
import type { EventStream } from "../../domain/value-objects/event-stream.value-object.ts";

export interface IRelayOutboxEventsJobSettings {
  /** Also the first wait after a failure. */
  pollIntervalMs: number;
  /** The longest pause of the whole loop, while Postgres or Kafka is unreachable. */
  maxBackoffMs: number;
  /** The longest wait of one failing stream. */
  maxStreamBackoffMs: number;
}

const BACKLOG_INTERVAL_MS = 10_000;
const SLOW_UNSENT_MS = 10_000;
const SLOW_LOG_INTERVAL_MS = 30_000;

interface IStreamBackoff {
  stream: EventStream;
  failures: number;
  retryAt: number;
}

type RunOutcome = "handled" | "nothing-due" | "unavailable" | "run-again";

export class RelayOutboxEventsJob {
  readonly #relayOutboxEvents: Pick<IRelayOutboxEvents, "execute">;
  readonly #measureOutboxBacklog: Pick<IMeasureOutboxBacklog, "execute">;
  readonly #logger: Logger;
  readonly #settings: IRelayOutboxEventsJobSettings;
  readonly #backoffs = new Map<string, IStreamBackoff>();
  /** Streams that just had a turn, or failed for a broker-wide reason; the others go first. */
  readonly #goLast = new Map<string, EventStream>();
  readonly #stopping = new AbortController();
  #failuresInARow = 0;
  #measuredAt = Number.NEGATIVE_INFINITY;
  #slowLoggedAt = Number.NEGATIVE_INFINITY;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(deps: {
    relayOutboxEvents: Pick<IRelayOutboxEvents, "execute">;
    measureOutboxBacklog: Pick<IMeasureOutboxBacklog, "execute">;
    logger: Logger;
    settings: IRelayOutboxEventsJobSettings;
  }) {
    this.#relayOutboxEvents = deps.relayOutboxEvents;
    this.#measureOutboxBacklog = deps.measureOutboxBacklog;
    this.#logger = deps.logger;
    this.#settings = deps.settings;
  }

  start(): void {
    if (this.#loop !== null) {
      throw new Error("RelayOutboxEventsJob is already started.");
    }
    this.#running = true;
    this.#loop = this.#run();
  }

  async stop(): Promise<void> {
    this.#running = false;
    this.#stopping.abort();
    this.#wake?.();
    await this.#loop;
  }

  async #run(): Promise<void> {
    while (this.#running) {
      await this.#checkBacklog();
      const outcome = await this.#runOnce();
      if (outcome === "unavailable") {
        this.#failuresInARow += 1;
        await this.#sleep(this.#doubled(this.#failuresInARow, this.#settings.maxBackoffMs));
      } else if (outcome !== "run-again") {
        this.#failuresInARow = 0;
        if (outcome === "nothing-due") {
          await this.#sleep(this.#settings.pollIntervalMs);
        }
      }
    }
  }

  async #runOnce(): Promise<RunOutcome> {
    if (!this.#running) {
      return "handled";
    }
    let result: RelayOutboxEventsResult;
    try {
      result = await this.#relayOutboxEvents.execute({
        skip: this.#streamsToSkip(),
        signal: this.#stopping.signal,
      });
    } catch (error) {
      this.#logger.error({ error_code: errorCodeOf(error) }, "Outbox relay run failed");
      return "unavailable";
    }
    switch (result.outcome) {
      case "nothing_due":
        return this.#onNothingDue();
      case "failed":
        return this.#onFailed(result);
      case "handled":
        return this.#onHandled(result);
    }
  }

  #onNothingDue(): RunOutcome {
    if (this.#goLast.size === 0) {
      return "nothing-due";
    }
    this.#goLast.clear();
    return "run-again";
  }

  #onHandled({ stream, sent, waitedMs }: IRelayedEvents): RunOutcome {
    this.#backoffs.delete(stream.key);
    if (sent > 0) {
      // Security: without this, one workspace could flood its stream and hold back every other one.
      this.#goLast.set(stream.key, stream);
      this.#logger.info({ ...fieldsOf(stream), sent, waited_ms: waitedMs }, "Events sent to Kafka");
    }
    return "handled";
  }

  #onFailed({ stream, sent, eventId, reason, attempts }: IFailedRelay): RunOutcome {
    this.#logger.error(
      { event_id: eventId, ...fieldsOf(stream), reason, attempts, sent },
      "Event could not be sent to Kafka; it will be tried again",
    );
    if (isBrokerWide(reason)) {
      this.#goLast.set(stream.key, stream);
      return "unavailable";
    }
    // After progress it is another event that fails, so its wait starts over.
    const earlierFailures = sent > 0 ? 0 : (this.#backoffs.get(stream.key)?.failures ?? 0);
    const failures = earlierFailures + 1;
    const waitMs = this.#doubled(failures, this.#settings.maxStreamBackoffMs);
    this.#backoffs.set(stream.key, {
      stream,
      failures,
      retryAt: performance.now() + waitMs,
    });
    return "handled";
  }

  async #checkBacklog(): Promise<void> {
    const now = performance.now();
    if (now - this.#measuredAt < BACKLOG_INTERVAL_MS) {
      return;
    }
    this.#measuredAt = now;
    try {
      this.#reportBacklog(await this.#measureOutboxBacklog.execute(), now);
    } catch (error) {
      this.#logger.error({ error_code: errorCodeOf(error) }, "Outbox backlog check failed");
    }
  }

  #reportBacklog({ pending, oldestUnsentAgeMs }: IMeasureOutboxBacklogResult, now: number): void {
    if (
      oldestUnsentAgeMs === null ||
      oldestUnsentAgeMs <= SLOW_UNSENT_MS ||
      now - this.#slowLoggedAt < SLOW_LOG_INTERVAL_MS
    ) {
      return;
    }
    this.#slowLoggedAt = now;
    this.#logger.error(
      { pending, oldest_unsent_age_ms: oldestUnsentAgeMs },
      "Events are waiting too long to be sent to Kafka",
    );
  }

  #streamsToSkip(): EventStream[] {
    const now = performance.now();
    const waiting = [...this.#backoffs.values()]
      .filter((backoff) => backoff.retryAt > now)
      .map((backoff) => backoff.stream);
    return [...waiting, ...this.#goLast.values()];
  }

  #doubled(failures: number, maxMs: number): number {
    return Math.min(this.#settings.pollIntervalMs * 2 ** (failures - 1), maxMs);
  }

  #sleep(ms: number): Promise<void> {
    if (!this.#running) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.#wake = () => {
        clearTimeout(timer);
        resolve();
      };
    }).finally(() => {
      this.#wake = null;
    });
  }
}

function fieldsOf(stream: EventStream): {
  workspace_id: string;
  topic: string;
} {
  return { workspace_id: stream.workspaceId.value, topic: stream.topic };
}
