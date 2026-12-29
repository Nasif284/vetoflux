import { Producer } from "@platformatic/kafka";
import type {
  IEventMessage,
  IEventPublisher,
  PublishEventResult,
} from "../../../application/ports/services/event-publisher.port.ts";
import {
  RelayFailureReasons,
  type RelayFailureReason,
} from "../../../domain/enums/relay-failure-reason.enum.ts";
import type { KafkaClientOptions } from "./kafka-client-options.ts";
import { failureReasonOf, isFatalProducerError } from "./kafka-failure-reason.ts";

export type KafkaProducer = Pick<Producer, "send" | "metadata" | "close">;

export interface IPreparedTopics {
  missingTopics: string[];
  /** Why Kafka could not be asked; null when it answered for every topic. */
  failure: RelayFailureReason | null;
}

export class KafkaEventPublisher implements IEventPublisher {
  readonly #options: KafkaClientOptions;
  readonly #createProducer: (options: KafkaClientOptions) => KafkaProducer;
  #producer: KafkaProducer | null = null;

  constructor(deps: {
    options: KafkaClientOptions;
    createProducer?: (options: KafkaClientOptions) => KafkaProducer;
  }) {
    this.#options = deps.options;
    this.#createProducer = deps.createProducer ?? ((options) => new Producer(options));
  }

  /** Connects and looks for the topics; never creates one. */
  async prepare(topics: readonly string[]): Promise<IPreparedTopics> {
    const missingTopics: string[] = [];
    for (const topic of topics) {
      try {
        await this.#current().metadata({
          topics: [topic],
          autocreateTopics: false,
        });
      } catch (error) {
        const reason = failureReasonOf(error);
        if (reason !== RelayFailureReasons.TOPIC_MISSING) {
          return { missingTopics, failure: reason };
        }
        missingTopics.push(topic);
      }
    }
    return { missingTopics, failure: null };
  }

  async publish(message: IEventMessage): Promise<PublishEventResult> {
    try {
      await this.#current().send({
        messages: [
          {
            topic: message.stream.topic,
            // A Buffer, because the partitioner sends every other kind of key to partition 0.
            key: Buffer.from(message.stream.workspaceId.value),
            value: Buffer.from(message.value),
            headers: new Map([
              [Buffer.from("event_type"), Buffer.from(message.eventType)],
              [Buffer.from("schema_version"), Buffer.from(String(message.schemaVersion))],
            ]),
          },
        ],
      });
      return { outcome: "sent" };
    } catch (error) {
      if (isFatalProducerError(error)) {
        await this.close();
      }
      // Security: only the reason leaves here, because a Kafka error can carry message contents.
      return { outcome: "failed", reason: failureReasonOf(error) };
    }
  }

  async close(): Promise<void> {
    const producer = this.#producer;
    this.#producer = null;
    try {
      await producer?.close(true);
    } catch {
      // The producer is not used again, and unacknowledged events are still unsent in Postgres.
    }
  }

  #current(): KafkaProducer {
    this.#producer ??= this.#createProducer(this.#options);
    return this.#producer;
  }
}
