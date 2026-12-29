import { createServer, type AddressInfo, type Socket } from "node:net";
import { startKafka, type IStartedKafka } from "@vetoflux/testkit/kafka";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { IEventMessage } from "../../../../src/modules/event-relay/application/ports/services/event-publisher.port.ts";
import { EventStream } from "../../../../src/modules/event-relay/domain/value-objects/event-stream.value-object.ts";
import { kafkaClientOptions } from "../../../../src/modules/event-relay/infrastructure/services/kafka/kafka-client-options.ts";
import { KafkaEventPublisher } from "../../../../src/modules/event-relay/infrastructure/services/kafka/kafka-event-publisher.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { anOutboxRelayConfig } from "../../../builders/outbox-relay-config.builder.ts";
import { readMessages } from "../kafka-reader.ts";

const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-000000000001";
const VALUE = Buffer.from([0x00, 0x01, 0xfe, 0xff]);

// Murmur2 partitions out of 3, the same as Kafka's own Java producer chooses for these keys.
const PARTITIONS: readonly [string, number][] = [
  ["0193a5e0-7b1c-7d2e-8f3a-000000000001", 2],
  ["0193a5e0-7b1c-7d2e-8f3a-000000000002", 1],
  ["0193a5e0-7b1c-7d2e-8f3a-000000000003", 0],
  ["0193a5e0-7b1c-7d2e-8f3a-000000000004", 2],
];

function messageFor(topic: string, workspaceId = WORKSPACE): IEventMessage {
  return {
    stream: EventStream.create(WorkspaceId.create(workspaceId), topic),
    eventType: "key.revoked",
    schemaVersion: 1,
    value: VALUE,
  };
}

describe("KafkaEventPublisher", () => {
  let kafka: IStartedKafka;
  const publishers: KafkaEventPublisher[] = [];

  function newPublisher(brokers = kafka.bootstrapServer): KafkaEventPublisher {
    const config = anOutboxRelayConfig()
      .with({ KAFKA_BROKERS: brokers, KAFKA_DELIVERY_TIMEOUT_MS: "2000" })
      .build();
    const publisher = new KafkaEventPublisher({ options: kafkaClientOptions(config) });
    publishers.push(publisher);
    return publisher;
  }

  beforeAll(async () => {
    kafka = await startKafka();
  });

  afterEach(async () => {
    await kafka.reconnect();
    await Promise.all(publishers.splice(0).map((publisher) => publisher.close()));
  });

  afterAll(async () => {
    await kafka.stop();
  });

  it("the message has the workspace id as key, and the event_type and schema_version headers", async () => {
    await kafka.createTopic("message.shape", { partitions: 3 });

    const result = await newPublisher().publish(messageFor("message.shape"));

    expect(result).toEqual({ outcome: "sent" });
    const [message] = await readMessages(kafka.bootstrapServer, "message.shape", 1);
    expect(message?.key.toString("utf8")).toBe(WORKSPACE);
    expect(message?.value.equals(VALUE)).toBe(true);
    const headers = [...(message?.headers ?? [])].map(([name, value]) => [
      name.toString("utf8"),
      value.toString("utf8"),
    ]);
    expect(headers).toEqual([
      ["event_type", "key.revoked"],
      ["schema_version", "1"],
    ]);
  });

  it("one workspace always lands on one partition, the murmur2 one for its key", async () => {
    await kafka.createTopic("partitions", { partitions: 3 });
    const publisher = newPublisher();

    for (const [workspaceId] of [...PARTITIONS, ...PARTITIONS]) {
      expect(await publisher.publish(messageFor("partitions", workspaceId))).toEqual({
        outcome: "sent",
      });
    }

    const messages = await readMessages(kafka.bootstrapServer, "partitions", 2 * PARTITIONS.length);
    for (const [workspaceId, partition] of PARTITIONS) {
      const landed = messages.filter((message) => message.key.toString("utf8") === workspaceId);
      expect(landed.map((message) => message.partition)).toEqual([partition, partition]);
    }
  });

  it("a missing topic gives topic_missing and is not created", async () => {
    const publisher = newPublisher();

    expect(await publisher.prepare(["not.there"])).toEqual({
      missingTopics: ["not.there"],
      refusedTopics: [],
      failure: null,
    });
    expect(await publisher.publish(messageFor("not.there"))).toEqual({
      outcome: "failed",
      reason: "topic_missing",
    });
    expect(await kafka.topicNames()).not.toContain("not.there");
  });

  it("sends to a topic that was missing once it exists, without a restart", async () => {
    const publisher = newPublisher();
    await publisher.publish(messageFor("created.later"));

    await kafka.createTopic("created.later", { partitions: 3 });

    await expect
      .poll(() => publisher.publish(messageFor("created.later")), { timeout: 15_000 })
      .toEqual({ outcome: "sent" });
  });

  it("finds the topics that exist", async () => {
    await kafka.createTopic("exists", { partitions: 3 });

    expect(await newPublisher().prepare(["exists"])).toEqual({
      missingTopics: [],
      refusedTopics: [],
      failure: null,
    });
  });

  it("Kafka unreachable gives kafka_unavailable, and the event is sent after it returns", async () => {
    await kafka.createTopic("outage", { partitions: 3 });
    const publisher = newPublisher();
    await kafka.disconnect();

    expect(await publisher.prepare(["outage"])).toEqual({
      missingTopics: [],
      refusedTopics: [],
      failure: "kafka_unavailable",
    });
    expect(await publisher.publish(messageFor("outage"))).toEqual({
      outcome: "failed",
      reason: "kafka_unavailable",
    });

    await kafka.reconnect();
    await expect
      .poll(() => publisher.publish(messageFor("outage")), { timeout: 15_000 })
      .toEqual({ outcome: "sent" });
  });

  it("a broker that accepts connections but never answers does not block the start", async () => {
    const sockets: Socket[] = [];
    const silent = createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => {
      silent.listen(0, "127.0.0.1", resolve);
    });
    const { port } = silent.address() as AddressInfo;
    const publisher = newPublisher(`127.0.0.1:${String(port)}`);
    const started = performance.now();

    const { failure } = await publisher.prepare(["any"]);
    const waitedMs = performance.now() - started;
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => silent.close(resolve));

    expect(failure).toBe("kafka_timeout");
    expect(waitedMs).toBeLessThan(4_000);
  });

  it("recovers when a connection that already worked is lost", async () => {
    await kafka.createTopic("lost.connection", { partitions: 3 });
    const publisher = newPublisher();
    expect(await publisher.publish(messageFor("lost.connection"))).toEqual({ outcome: "sent" });

    await kafka.disconnect();
    const during = await publisher.publish(messageFor("lost.connection"));
    await kafka.reconnect();

    expect(during).toMatchObject({ outcome: "failed" });
    await expect
      .poll(() => publisher.publish(messageFor("lost.connection")), { timeout: 15_000 })
      .toEqual({ outcome: "sent" });
  });
});
