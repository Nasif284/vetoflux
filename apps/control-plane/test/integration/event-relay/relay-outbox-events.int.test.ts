import type { INestApplicationContext } from "@nestjs/common";
import {
  CONFIG_CHANGES_TOPIC,
  encodeConfigChanged,
  encodeToolChanged,
  TOOL_CHANGES_TOPIC,
  ToolChangeDetector,
  ToolChangeType,
} from "@vetoflux/events";
import { startKafka, type IStartedKafka } from "@vetoflux/testkit/kafka";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import type {
  IEventMessage,
  IEventPublisher,
  PublishEventResult,
} from "../../../src/modules/event-relay/application/ports/services/event-publisher.port.ts";
import { RelayOutboxEventsUseCase } from "../../../src/modules/event-relay/application/use-cases/relay-outbox-events.use-case.ts";
import { kafkaClientOptions } from "../../../src/modules/event-relay/infrastructure/services/kafka/kafka-client-options.ts";
import { KafkaEventPublisher } from "../../../src/modules/event-relay/infrastructure/services/kafka/kafka-event-publisher.ts";
import { PrismaEventRelayTransaction } from "../../../src/modules/event-relay/infrastructure/services/prisma/prisma-event-relay-transaction.ts";
import { ProtobufEnvelopeEncoder } from "../../../src/modules/event-relay/infrastructure/services/protobuf/protobuf-envelope-encoder.ts";
import { createOutboxRelay } from "../../../src/outbox-relay/outbox-relay.factory.ts";
import type { OutboxRelayConfig } from "../../../src/shared/infrastructure/config/outbox-relay-config.ts";
import { DatabaseRoleError } from "../../../src/shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { SystemClock } from "../../../src/shared/infrastructure/system/system-clock.ts";
import { anOutboxRelayConfig } from "../../builders/outbox-relay-config.builder.ts";
import { CapturedLogDestination } from "../../fakes/shared/services/captured-log-destination.ts";
import {
  requireUrl,
  rowId,
  seedUsersAndWorkspaces,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../upstreams/upstreams-seed.ts";
import { firstCopies, readEnvelopes } from "./kafka-reader.ts";
import { insertOutboxRow } from "./outbox-seed.ts";

const WAIT = { timeout: 20_000, interval: 50 };
const EVENT_TYPE = "key.revoked";

const PAYLOAD = encodeConfigChanged({
  changeType: EVENT_TYPE,
  entityType: "agent_key",
  entityId: rowId(900),
  entityNameAtEvent: "ci key",
  actorUserId: rowId(901),
  actorIp: "192.0.2.10",
  changedFields: [],
  summary: "Agent key revoked.",
  configVersion: 7n,
  policyVersionNo: 0,
});

const TOOL_PAYLOAD = encodeToolChanged({
  changeType: ToolChangeType.TOOL_CHANGE_TYPE_DISCOVERED,
  toolId: rowId(902),
  toolName: "search",
  upstreamId: rowId(903),
  upstreamNameAtEvent: "files",
  oldDescriptionHash: Buffer.alloc(0),
  newDescriptionHash: Buffer.alloc(32, 1),
  oldSchemaHash: Buffer.alloc(0),
  newSchemaHash: Buffer.alloc(32, 2),
  detectedBy: ToolChangeDetector.TOOL_CHANGE_DETECTOR_SYNC_JOB,
  scanFindings: [],
  actorUserId: "",
  toolHeld: true,
  configVersion: 8n,
  actorIp: "",
});

/** Dies like a killed process: after the acknowledged send, before the commit. */
class CrashingPublisher implements IEventPublisher {
  readonly #publisher: IEventPublisher;
  readonly #crashAfter: number;
  #sent = 0;

  constructor(publisher: IEventPublisher, crashAfter: number) {
    this.#publisher = publisher;
    this.#crashAfter = crashAfter;
  }

  async publish(message: IEventMessage): Promise<PublishEventResult> {
    const result = await this.#publisher.publish(message);
    this.#sent += 1;
    if (this.#sent === this.#crashAfter) {
      throw new Error("made-up crash");
    }
    return result;
  }
}

describe("the outbox relay with real Postgres and Kafka", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let kafka: IStartedKafka;
  let logs: CapturedLogDestination;
  let running: INestApplicationContext[] = [];
  let cleanUps: (() => Promise<void>)[] = [];

  function relayConfig(overrides: Record<string, string> = {}): OutboxRelayConfig {
    return anOutboxRelayConfig()
      .with({
        OUTBOX_RELAY_DATABASE_URL: requireUrl(urls, "s4_relay"),
        KAFKA_BROKERS: kafka.bootstrapServer,
        KAFKA_DELIVERY_TIMEOUT_MS: "2000",
        ...overrides,
      })
      .build();
  }

  async function startRelay(overrides: Record<string, string> = {}): Promise<void> {
    running.push(await createOutboxRelay(relayConfig(overrides), { logDestination: logs }));
  }

  /** One relay without its loop, with its own database and Kafka connections. */
  function newRelay(
    wrap: (publisher: IEventPublisher) => IEventPublisher = (publisher) => publisher,
    maxEvents = 50,
  ): RelayOutboxEventsUseCase {
    const prisma = createPrismaClient(requireUrl(urls, "s4_relay"));
    const publisher = new KafkaEventPublisher({ options: kafkaClientOptions(relayConfig()) });
    cleanUps.push(async () => {
      await publisher.close();
      await prisma.$disconnect();
    });
    return new RelayOutboxEventsUseCase({
      transaction: new PrismaEventRelayTransaction(prisma, { timeoutMs: 15_000 }),
      encoder: new ProtobufEnvelopeEncoder({ instanceId: "relay-test", buildVersion: "test" }),
      publisher: wrap(publisher),
      clock: new SystemClock(),
      maxEvents,
      sendBudgetMs: 5_000,
    });
  }

  async function seedEvents(workspaceId: string, first: number, count: number): Promise<string[]> {
    const ids = Array.from({ length: count }, (_value, index) => rowId(first + index));
    for (const id of ids) {
      await insertOutboxRow(admin, { id, workspaceId, eventType: EVENT_TYPE, payload: PAYLOAD });
    }
    return ids;
  }

  async function unsentCount(): Promise<number> {
    const rows = await admin.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM outbox_events WHERE published_at IS NULL`;
    return Number(rows[0]?.n ?? -1n);
  }

  const read = (topic: string, expected: number) =>
    readEnvelopes(kafka.bootstrapServer, topic, expected);

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  // Each test needs empty topics, and the topic names are fixed.
  beforeEach(async () => {
    kafka = await startKafka();
    logs = new CapturedLogDestination();
    await admin.$executeRaw`TRUNCATE outbox_events, workspaces, users CASCADE`;
    await seedUsersAndWorkspaces(admin);
  });

  afterEach(async () => {
    await Promise.all(running.map((relay) => relay.close()));
    await Promise.all(cleanUps.map((cleanUp) => cleanUp()));
    running = [];
    cleanUps = [];
    await kafka.stop();
  });

  async function createTopics(): Promise<void> {
    await kafka.createTopic(CONFIG_CHANGES_TOPIC, { partitions: 3 });
    await kafka.createTopic(TOOL_CHANGES_TOPIC, { partitions: 3 });
  }

  it("two relays never send events of one stream out of order", async () => {
    await createTopics();
    const ofA = await seedEvents(WORKSPACE_A, 1000, 40);
    const ofB = await seedEvents(WORKSPACE_B, 2000, 40);
    // Small batches, so the two relays take turns on both streams.
    const relays = [newRelay(undefined, 3), newRelay(undefined, 3)];
    const handled = [0, 0];

    await Promise.all(
      relays.map(async (relay, index) => {
        while ((await unsentCount()) > 0) {
          const result = await relay.execute({ skip: [] });
          handled[index] = (handled[index] ?? 0) + (result.outcome === "handled" ? 1 : 0);
        }
      }),
    );

    const envelopes = await read(CONFIG_CHANGES_TOPIC, 80);
    const idsOf = (workspaceId: string): string[] =>
      envelopes.filter((one) => one.workspaceId === workspaceId).map((one) => one.eventId);
    expect(idsOf(WORKSPACE_A)).toEqual(ofA);
    expect(idsOf(WORKSPACE_B)).toEqual(ofB);
    expect(Math.min(...handled)).toBeGreaterThan(0);
  });

  it("a relay that crashes after the send sends again with the same event_id", async () => {
    await createTopics();
    const [id] = await seedEvents(WORKSPACE_A, 1000, 1);

    const crashing = newRelay((publisher) => new CrashingPublisher(publisher, 1));
    await expect(crashing.execute({ skip: [] })).rejects.toThrow("made-up crash");
    expect(await unsentCount()).toBe(1);
    await newRelay().execute({ skip: [] });

    const envelopes = await read(CONFIG_CHANGES_TOPIC, 2);
    expect(envelopes.map((envelope) => envelope.eventId)).toEqual([id, id]);
    expect(await unsentCount()).toBe(0);
  });

  it("the first copy of every event is in seq order after a crash and a retry", async () => {
    await createTopics();
    const ids = await seedEvents(WORKSPACE_A, 1000, 5);

    const crashing = newRelay((publisher) => new CrashingPublisher(publisher, 3));
    await expect(crashing.execute({ skip: [] })).rejects.toThrow("made-up crash");
    await newRelay().execute({ skip: [] });

    const envelopes = await read(CONFIG_CHANGES_TOPIC, 8);
    expect(envelopes.map((envelope) => envelope.eventId)).toEqual([...ids.slice(0, 3), ...ids]);
    expect(firstCopies(envelopes)).toEqual(ids);
  });

  it("one poison event stops its stream and no other workspace", async () => {
    await createTopics();
    const poison = rowId(1000);
    await insertOutboxRow(admin, { id: poison, eventType: EVENT_TYPE, payload: new Uint8Array(3) });
    const behind = await seedEvents(WORKSPACE_A, 1001, 2);
    const tool = rowId(1100);
    await insertOutboxRow(admin, {
      id: tool,
      topic: TOOL_CHANGES_TOPIC,
      eventType: "tool.discovered",
      payload: TOOL_PAYLOAD,
    });
    const ofB = await seedEvents(WORKSPACE_B, 2000, 3);

    await startRelay();

    await expect.poll(unsentCount, WAIT).toBe(1 + behind.length);
    const sent = await read(CONFIG_CHANGES_TOPIC, ofB.length);
    expect(sent.map((envelope) => envelope.eventId)).toEqual(ofB);
    const tools = await read(TOOL_CHANGES_TOPIC, 1);
    expect(tools.map((envelope) => envelope.eventId)).toEqual([tool]);
    const [row] = await admin.$queryRaw<{ error: string; attempts: number }[]>`
      SELECT last_error AS error, attempts FROM outbox_events WHERE id = ${poison}::uuid`;
    expect(row?.error).toBe("payload_unreadable");
    expect(row?.attempts).toBeGreaterThan(0);
  });

  it("starts while Kafka is down and sends once it is back", async () => {
    await createTopics();
    const ids = await seedEvents(WORKSPACE_A, 1000, 2);
    await kafka.disconnect();

    await startRelay();
    expect(logs.lines().join("")).toContain("Kafka is not reachable yet");
    await kafka.reconnect();

    await expect.poll(unsentCount, WAIT).toBe(0);
    const envelopes = await read(CONFIG_CHANGES_TOPIC, 2);
    expect(firstCopies(envelopes)).toEqual(ids);
  });

  it("names a missing topic in the log, relays the other one and never creates it", async () => {
    await kafka.createTopic(CONFIG_CHANGES_TOPIC, { partitions: 3 });
    const [sent] = await seedEvents(WORKSPACE_A, 1000, 1);
    await insertOutboxRow(admin, {
      id: rowId(1100),
      topic: TOOL_CHANGES_TOPIC,
      eventType: "tool.discovered",
      payload: TOOL_PAYLOAD,
    });

    await startRelay();

    await expect.poll(unsentCount, WAIT).toBe(1);
    expect((await read(CONFIG_CHANGES_TOPIC, 1)).map((one) => one.eventId)).toEqual([sent]);
    expect(logs.entries()).toContainEqual(
      expect.objectContaining({
        topic: TOOL_CHANGES_TOPIC,
        msg: "Kafka topic is missing; its events wait until it exists",
      }),
    );
    expect(await kafka.topicNames()).not.toContain(TOOL_CHANGES_TOPIC);
  });
});

describe("the outbox relay's database login", () => {
  const { urls } = inject("postgres");

  it.each(["s4_app", "s4_system", "s4_publisher"])(
    "the start fails for a login without the relay's rights: %s",
    async (login) => {
      const config = anOutboxRelayConfig()
        .with({ OUTBOX_RELAY_DATABASE_URL: requireUrl(urls, login) })
        .build();

      await expect(
        createOutboxRelay(config, { logDestination: new CapturedLogDestination() }),
      ).rejects.toThrow(DatabaseRoleError);
    },
  );
});
