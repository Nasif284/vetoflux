import type { OutboxEvent } from "../../domain/entities/outbox-event.entity.ts";
import type { RelayFailureReason } from "../../domain/enums/relay-failure-reason.enum.ts";
import { EventRelayErrors } from "../../domain/errors/event-relay.errors.ts";
import type { EventStream } from "../../domain/value-objects/event-stream.value-object.ts";
import type { IOutboxEventRepository } from "../ports/repositories/outbox-event.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IEnvelopeEncoder } from "../ports/services/envelope-encoder.port.ts";
import type {
  IEventPublisher,
  PublishEventResult,
} from "../ports/services/event-publisher.port.ts";
import type { IEventRelayTransaction } from "../ports/services/event-relay-transaction.port.ts";
import type {
  IRelayOutboxEvents,
  IRelayOutboxEventsInput,
  RelayOutboxEventsResult,
} from "../ports/use-cases/relay-outbox-events.use-case.port.ts";

interface ISendRun {
  sent: readonly OutboxEvent[];
  failure: { event: OutboxEvent; reason: RelayFailureReason } | null;
}

export class RelayOutboxEventsUseCase implements IRelayOutboxEvents {
  readonly #transaction: IEventRelayTransaction;
  readonly #encoder: IEnvelopeEncoder;
  readonly #publisher: IEventPublisher;
  readonly #clock: IClock;
  readonly #maxEvents: number;
  readonly #sendBudgetMs: number;

  constructor(deps: {
    transaction: IEventRelayTransaction;
    encoder: IEnvelopeEncoder;
    publisher: IEventPublisher;
    clock: IClock;
    maxEvents: number;
    /** No event is sent later than this after the claim; one already being sent finishes. */
    sendBudgetMs: number;
  }) {
    if (!Number.isInteger(deps.maxEvents) || deps.maxEvents < 1) {
      throw EventRelayErrors.batchSizeInvalid();
    }
    this.#transaction = deps.transaction;
    this.#encoder = deps.encoder;
    this.#publisher = deps.publisher;
    this.#clock = deps.clock;
    this.#maxEvents = deps.maxEvents;
    this.#sendBudgetMs = deps.sendBudgetMs;
  }

  execute({ skip, signal }: IRelayOutboxEventsInput): Promise<RelayOutboxEventsResult> {
    return this.#transaction.run(async ({ outboxEvents }) => {
      const stream = await outboxEvents.claimNextStream({ skip });
      return stream === null
        ? { outcome: "nothing_due" }
        : await this.#relay(stream, outboxEvents, signal);
    });
  }

  async #relay(
    stream: EventStream,
    outboxEvents: IOutboxEventRepository,
    signal: AbortSignal | undefined,
  ): Promise<RelayOutboxEventsResult> {
    const events = await outboxEvents.loadUnsent(stream, this.#maxEvents);
    const { sent, failure } = await this.#sendInOrder(events, signal);

    if (sent.length > 0) {
      await outboxEvents.markPublished(sent.map((event) => event.id));
    }
    if (failure !== null) {
      const { event, reason } = failure;
      await outboxEvents.recordFailure(event.id, reason);
      return {
        outcome: "failed",
        stream,
        sent: sent.length,
        eventId: event.id,
        reason,
        attempts: event.attempts + 1,
      };
    }
    return {
      outcome: "handled",
      stream,
      sent: sent.length,
      waitedMs: this.#waitedMs(sent[0]),
    };
  }

  async #sendInOrder(
    events: readonly OutboxEvent[],
    signal: AbortSignal | undefined,
  ): Promise<ISendRun> {
    const deadline = this.#clock.now().getTime() + this.#sendBudgetMs;
    const sent: OutboxEvent[] = [];
    for (const event of events) {
      if (signal?.aborted === true || this.#clock.now().getTime() >= deadline) {
        break;
      }
      // Security: sending past an unacknowledged event could undo a removal at the consumer.
      const result = await this.#send(event);
      if (result.outcome === "failed") {
        return { sent, failure: { event, reason: result.reason } };
      }
      sent.push(event);
    }
    return { sent, failure: null };
  }

  async #send(event: OutboxEvent): Promise<PublishEventResult> {
    const encoded = this.#encoder.encode(event, this.#clock.now());
    if (encoded.outcome === "failed") {
      return encoded;
    }
    return this.#publisher.publish({
      stream: event.stream,
      eventType: event.eventType,
      schemaVersion: event.schemaVersion,
      value: encoded.value,
    });
  }

  #waitedMs(oldest: OutboxEvent | undefined): number | null {
    return oldest === undefined
      ? null
      : Math.max(0, this.#clock.now().getTime() - oldest.createdAt.getTime());
  }
}
