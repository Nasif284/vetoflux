import {
  NetworkError,
  ProtocolError,
  type ClusterMetadata,
  type MetadataOptions,
  type ProduceResult,
  type SendOptions,
} from "@platformatic/kafka";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anOutboxRelayConfig } from "../../../../../../test/builders/outbox-relay-config.builder.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IEventMessage } from "../../../application/ports/services/event-publisher.port.ts";
import { RelayFailureReasons } from "../../../domain/enums/relay-failure-reason.enum.ts";
import { EventStream } from "../../../domain/value-objects/event-stream.value-object.ts";
import { kafkaClientOptions } from "./kafka-client-options.ts";
import { KafkaEventPublisher } from "./kafka-event-publisher.ts";

const TOPIC = "vf.config-changes.v1";
const OTHER_TOPIC = "vf.tool-changes.v1";
const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-0000000000aa";

const MESSAGE: IEventMessage = {
  stream: EventStream.create(WorkspaceId.create(WORKSPACE.toUpperCase()), TOPIC),
  eventType: "key.revoked",
  schemaVersion: 1,
  value: new Uint8Array([1, 2, 3]),
};

const SENT = { outcome: "sent" };
const failedWith = (reason: string): { outcome: string; reason: string } => ({
  outcome: "failed",
  reason,
});

const METADATA: ClusterMetadata = {
  id: "cluster",
  brokers: new Map(),
  controllerId: 1,
  topics: new Map(),
  lastUpdate: 0,
};

type Send = SendOptions<Buffer, Buffer, Buffer, Buffer>;

class ScriptedProducer {
  readonly sends: Send[] = [];
  readonly asked: string[][] = [];
  closes = 0;
  sendAnswer: () => Promise<ProduceResult> = () => Promise.resolve({ offsets: [] });
  metadataAnswer: (topics: string[]) => Promise<ClusterMetadata> = () => Promise.resolve(METADATA);
  closeAnswer: () => Promise<void> = () => Promise.resolve();

  send(options: Send): Promise<ProduceResult> {
    this.sends.push(options);
    return this.sendAnswer();
  }

  metadata(options: MetadataOptions): Promise<ClusterMetadata> {
    const topics = options.topics ?? [];
    this.asked.push(topics);
    return this.metadataAnswer(topics);
  }

  close(): Promise<void> {
    this.closes += 1;
    return this.closeAnswer();
  }
}

describe("KafkaEventPublisher", () => {
  const options = kafkaClientOptions(anOutboxRelayConfig().build());
  let producers: ScriptedProducer[];
  let receivedOptions: unknown[];
  let script: (producer: ScriptedProducer) => void;
  let publisher: KafkaEventPublisher;

  const producer = (index: number): ScriptedProducer => {
    const found = producers[index];
    if (found === undefined) {
      throw new Error(`no producer number ${String(index)} was created`);
    }
    return found;
  };

  beforeEach(() => {
    producers = [];
    receivedOptions = [];
    script = () => undefined;
    publisher = new KafkaEventPublisher({
      options,
      createProducer: (given) => {
        const created = new ScriptedProducer();
        script(created);
        producers.push(created);
        receivedOptions.push(given);
        return created;
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends one message with the lower-case workspace id as key and the two headers", async () => {
    await expect(publisher.publish(MESSAGE)).resolves.toEqual(SENT);

    expect(receivedOptions[0]).toEqual(options);
    expect(producer(0).sends).toHaveLength(1);
    expect(producer(0).sends[0]?.messages).toHaveLength(1);
    const sent = producer(0).sends[0]?.messages[0];
    expect(sent?.topic).toBe(TOPIC);
    expect(sent?.key).toEqual(Buffer.from(WORKSPACE));
    expect(sent?.value).toEqual(Buffer.from([1, 2, 3]));
    expect(sent?.headers).toEqual(
      new Map([
        [Buffer.from("event_type"), Buffer.from("key.revoked")],
        [Buffer.from("schema_version"), Buffer.from("1")],
      ]),
    );
  });

  it("answers sent only after the send resolves", async () => {
    let acknowledge: () => void = () => undefined;
    script = (created) => {
      created.sendAnswer = () =>
        new Promise((resolve) => {
          acknowledge = () => {
            resolve({ offsets: [] });
          };
        });
    };
    let answered = false;

    const publishing = publisher.publish(MESSAGE).then((result) => {
      answered = true;
      return result;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(answered).toBe(false);
    acknowledge();

    await expect(publishing).resolves.toEqual(SENT);
  });

  it.each<[string, Error, string]>([
    ["a network error", new NetworkError("made-up"), RelayFailureReasons.KAFKA_UNAVAILABLE],
    [
      "a refused topic",
      new ProtocolError("TOPIC_AUTHORIZATION_FAILED"),
      RelayFailureReasons.TOPIC_NOT_AUTHORIZED,
    ],
    ["an unknown error", new Error("made-up"), RelayFailureReasons.KAFKA_REJECTED],
  ])("never throws: %s becomes a reason and the producer is kept", async (_name, error, reason) => {
    script = (created) => {
      created.sendAnswer = () => Promise.reject(error);
    };

    await expect(publisher.publish(MESSAGE)).resolves.toEqual(failedWith(reason));
    await expect(publisher.publish(MESSAGE)).resolves.toEqual(failedWith(reason));

    expect(producers).toHaveLength(1);
    expect(producer(0).closes).toBe(0);
  });

  it("never throws when the send throws at once", async () => {
    script = (created) => {
      created.sendAnswer = () => {
        throw new Error("made-up");
      };
    };

    await expect(publisher.publish(MESSAGE)).resolves.toEqual(
      failedWith(RelayFailureReasons.KAFKA_REJECTED),
    );
  });

  it("replaces the producer after a fatal producer error, ignoring a failing close", async () => {
    script = (created) => {
      if (producers.length === 0) {
        created.sendAnswer = () => Promise.reject(new ProtocolError("PRODUCER_FENCED"));
        created.closeAnswer = () => Promise.reject(new Error("made-up"));
      }
    };

    await expect(publisher.publish(MESSAGE)).resolves.toEqual(
      failedWith(RelayFailureReasons.KAFKA_UNAVAILABLE),
    );
    await expect(publisher.publish(MESSAGE)).resolves.toEqual(SENT);

    expect(producers).toHaveLength(2);
    expect(producer(0).closes).toBe(1);
    expect(producer(0).sends).toHaveLength(1);
    expect(producer(1).sends).toHaveLength(1);
  });

  it("prepare() asks for each topic and reports nothing wrong", async () => {
    await expect(publisher.prepare([TOPIC, OTHER_TOPIC])).resolves.toEqual({
      missingTopics: [],
      refusedTopics: [],
      failure: null,
    });

    expect(producer(0).asked).toEqual([[TOPIC], [OTHER_TOPIC]]);
    expect(producer(0).sends).toEqual([]);
  });

  it("prepare() names a missing topic and still checks the other", async () => {
    script = (created) => {
      created.metadataAnswer = (topics) =>
        topics.includes(TOPIC)
          ? Promise.reject(new ProtocolError("UNKNOWN_TOPIC_OR_PARTITION"))
          : Promise.resolve(METADATA);
    };

    await expect(publisher.prepare([TOPIC, OTHER_TOPIC])).resolves.toEqual({
      missingTopics: [TOPIC],
      refusedTopics: [],
      failure: null,
    });
    expect(producer(0).asked).toHaveLength(2);
  });

  it.each<[Error, string]>([
    [new NetworkError("made-up"), RelayFailureReasons.KAFKA_UNAVAILABLE],
    [new ProtocolError("SASL_AUTHENTICATION_FAILED"), RelayFailureReasons.NOT_AUTHORIZED],
  ])("prepare() reports any other error as its failure and never throws", async (error, reason) => {
    script = (created) => {
      created.metadataAnswer = () => Promise.reject(error);
    };

    await expect(publisher.prepare([TOPIC, OTHER_TOPIC])).resolves.toEqual({
      missingTopics: [],
      refusedTopics: [],
      failure: reason,
    });
  });

  it("prepare() names a refused topic and still checks the other", async () => {
    script = (created) => {
      created.metadataAnswer = (topics) =>
        topics.includes(TOPIC)
          ? Promise.reject(new ProtocolError("TOPIC_AUTHORIZATION_FAILED"))
          : Promise.resolve(METADATA);
    };

    await expect(publisher.prepare([TOPIC, OTHER_TOPIC])).resolves.toEqual({
      missingTopics: [],
      refusedTopics: [TOPIC],
      failure: null,
    });
  });

  it("prepare() gives up after the delivery timeout when the broker never answers", async () => {
    vi.useFakeTimers();
    script = (created) => {
      created.metadataAnswer = () => new Promise(() => undefined);
    };

    const preparing = publisher.prepare([TOPIC, OTHER_TOPIC]);
    await vi.advanceTimersByTimeAsync(options.sendTimeout ?? 0);

    await expect(preparing).resolves.toMatchObject({
      failure: RelayFailureReasons.KAFKA_TIMEOUT,
    });
  });

  describe("when the broker names an address that is not local", () => {
    const remote: ClusterMetadata = {
      ...METADATA,
      brokers: new Map([
        [1, { host: "localhost", port: 9092, rack: null }],
        [2, { host: "10.0.0.5", port: 9092, rack: null }],
      ]),
    };

    beforeEach(() => {
      script = (created) => {
        created.metadataAnswer = () => Promise.resolve(remote);
      };
    });

    it("never sends an event without TLS", async () => {
      await expect(publisher.publish(MESSAGE)).resolves.toEqual(
        failedWith(RelayFailureReasons.BROKER_NOT_LOCAL),
      );

      expect(producer(0).sends).toEqual([]);
    });

    it("prepare() reports it", async () => {
      await expect(publisher.prepare([TOPIC])).resolves.toMatchObject({
        failure: RelayFailureReasons.BROKER_NOT_LOCAL,
      });
    });

    it("sends with TLS, which may use any address", async () => {
      const created = new ScriptedProducer();
      created.metadataAnswer = () => Promise.resolve(remote);
      const withTls = new KafkaEventPublisher({
        options: { ...options, tls: { rejectUnauthorized: true } },
        createProducer: () => created,
      });

      await expect(withTls.publish(MESSAGE)).resolves.toEqual(SENT);
    });
  });

  it("close() closes the producer, never throws and may be called twice", async () => {
    script = (created) => {
      created.closeAnswer = () => Promise.reject(new Error("made-up"));
    };
    await publisher.publish(MESSAGE);

    await expect(publisher.close()).resolves.toBeUndefined();
    await expect(publisher.close()).resolves.toBeUndefined();

    expect(producer(0).closes).toBeGreaterThan(0);
  });
});
