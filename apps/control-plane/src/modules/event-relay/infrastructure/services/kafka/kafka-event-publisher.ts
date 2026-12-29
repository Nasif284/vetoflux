import { Producer, TimeoutError } from "@platformatic/kafka";
import type {
  IEventMessage,
  IEventPublisher,
  PublishEventResult,
} from "../../../application/ports/services/event-publisher.port.ts";
import {
  RelayFailureReasons,
  type RelayFailureReason,
} from "../../../domain/enums/relay-failure-reason.enum.ts";
import { LOCAL_HOSTS } from "../../../../../shared/infrastructure/config/config-checks.ts";
import type { KafkaClientOptions } from "./kafka-client-options.ts";
import {
  BrokerNotLocalError,
  failureReasonOf,
  isFatalProducerError,
} from "./kafka-failure-reason.ts";

const DEFAULT_TIMEOUT_MS = 5_000;

export type KafkaProducer = Pick<Producer, "send" | "metadata" | "close">;

export interface IPreparedTopics {
  missingTopics: string[];
  /** Topics this login has no right on. */
  refusedTopics: string[];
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

  /** Connects and looks for the topics within the delivery timeout; never creates one. */
  async prepare(topics: readonly string[]): Promise<IPreparedTopics> {
    const missingTopics: string[] = [];
    const refusedTopics: string[] = [];
    try {
      await this.#withinTimeout(this.#lookFor(topics, missingTopics, refusedTopics));
      return { missingTopics, refusedTopics, failure: null };
    } catch (error) {
      const failure = failureReasonOf(error);
      if (failure === RelayFailureReasons.KAFKA_TIMEOUT) {
        // The client would keep asking in the background; the next send starts a new one.
        await this.close();
      }
      return { missingTopics: [...missingTopics], refusedTopics: [...refusedTopics], failure };
    }
  }

  async publish(message: IEventMessage): Promise<PublishEventResult> {
    try {
      const producer = this.#current();
      if (this.#options.tls === undefined) {
        await this.#withinTimeout(this.#findTopic(producer, message.stream.topic));
      }
      await producer.send({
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

  async #lookFor(topics: readonly string[], missing: string[], refused: string[]): Promise<void> {
    const producer = this.#current();
    for (const topic of topics) {
      try {
        await this.#findTopic(producer, topic);
      } catch (error) {
        const reason = failureReasonOf(error);
        if (reason === RelayFailureReasons.TOPIC_MISSING) {
          missing.push(topic);
        } else if (reason === RelayFailureReasons.TOPIC_NOT_AUTHORIZED) {
          refused.push(topic);
        } else {
          throw error;
        }
      }
    }
  }

  async #findTopic(producer: KafkaProducer, topic: string): Promise<void> {
    const { brokers } = await producer.metadata({ topics: [topic], autocreateTopics: false });
    const allLocal = [...brokers.values()].every(({ host }) => LOCAL_HOSTS.includes(host));
    // Security: the client follows any address a broker names, so a tunnel could lead outside.
    if (this.#options.tls === undefined && !allLocal) {
      throw new BrokerNotLocalError("Without TLS every broker must be local");
    }
  }

  async #withinTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new TimeoutError("Kafka did not answer in time"));
      }, this.#options.sendTimeout ?? DEFAULT_TIMEOUT_MS);
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  #current(): KafkaProducer {
    this.#producer ??= this.#createProducer(this.#options);
    return this.#producer;
  }
}
