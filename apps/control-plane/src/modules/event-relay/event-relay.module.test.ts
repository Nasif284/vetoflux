import { ProtocolError, type ClusterMetadata } from "@platformatic/kafka";
import { CONFIG_CHANGES_TOPIC } from "@vetoflux/events";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import { anOutboxRelayConfig } from "../../../test/builders/outbox-relay-config.builder.ts";
import { CapturedLogDestination } from "../../../test/fakes/shared/services/captured-log-destination.ts";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { EventRelayErrors } from "./domain/errors/event-relay.errors.ts";
import { EventRelayModule } from "./event-relay.module.ts";
import { kafkaClientOptions } from "./infrastructure/services/kafka/kafka-client-options.ts";
import { KafkaEventPublisher } from "./infrastructure/services/kafka/kafka-event-publisher.ts";
import { RelayOutboxEventsJob } from "./interface/jobs/relay-outbox-events.job.ts";

const METADATA: ClusterMetadata = {
  id: "cluster",
  brokers: new Map(),
  controllerId: 1,
  topics: new Map(),
  lastUpdate: 0,
};
const GOOD_LOGIN = {
  rolsuper: false,
  rolbypassrls: false,
  owned_tables: 0n,
  can_create_temp: false,
  can_read_events: true,
  can_mark_sent: true,
};

function setup(metadata: (topic: string) => Promise<ClusterMetadata>) {
  const steps: string[] = [];
  const destination = new CapturedLogDestination();
  const logger = createLogger({ service: "outbox-relay-test", level: "info", destination });
  const prisma = {
    $queryRaw: () => Promise.resolve([GOOD_LOGIN]),
    $disconnect: () => {
      steps.push("database closed");
      return Promise.resolve();
    },
  };
  const publisher = new KafkaEventPublisher({
    options: kafkaClientOptions(anOutboxRelayConfig().build()),
    createProducer: () => ({
      send: () => Promise.resolve({ offsets: [] }),
      metadata: ({ topics }: { topics?: string[] }) => metadata(topics?.[0] ?? ""),
      close: () => {
        steps.push("Kafka closed");
        return Promise.resolve();
      },
    }),
  });
  const job = new RelayOutboxEventsJob({
    relayOutboxEvents: {
      execute: async ({ signal }) => {
        steps.push("run started");
        await new Promise((resolve) => signal?.addEventListener("abort", resolve));
        steps.push("run finished");
        return { outcome: "nothing_due" };
      },
    },
    measureOutboxBacklog: {
      execute: () => Promise.resolve({ pending: 0, oldestUnsentAgeMs: null }),
    },
    logger,
    settings: { pollIntervalMs: 100, maxBackoffMs: 1_000, maxStreamBackoffMs: 1_000 },
  });
  const module = new EventRelayModule(prisma as unknown as PrismaClient, publisher, job, logger);
  return { module, steps, destination };
}

const refuse = (apiId: string) => () => Promise.reject(new ProtocolError(apiId));

/** Long enough for the job to begin its first run. */
async function startAndStop(module: EventRelayModule): Promise<void> {
  await module.onApplicationBootstrap();
  await new Promise((resolve) => setImmediate(resolve));
  await module.beforeApplicationShutdown();
  await module.onApplicationShutdown();
}

describe("EventRelayModule", () => {
  it("does not start when Kafka refuses the login", async () => {
    const { module, steps } = setup(refuse("SASL_AUTHENTICATION_FAILED"));

    await expect(module.onApplicationBootstrap()).rejects.toThrow(
      EventRelayErrors.kafkaAccessDenied().message,
    );

    expect(steps).not.toContain("run started");
  });

  it("does not start without TLS when Kafka names a broker that is not local", async () => {
    const brokers = new Map([[1, { host: "10.0.0.5", port: 9092, rack: null }]]);
    const { module, steps } = setup(() => Promise.resolve({ ...METADATA, brokers }));

    await expect(module.onApplicationBootstrap()).rejects.toThrow(
      EventRelayErrors.brokerNotLocal().message,
    );

    expect(steps).not.toContain("run started");
  });

  it("starts with a warning when Kafka does not answer in time", async () => {
    const { module, steps, destination } = setup(refuse("REQUEST_TIMED_OUT"));

    await startAndStop(module);

    expect(steps).toContain("run started");
    expect(destination.lines().join("")).toContain("Kafka is not reachable yet");
  });

  it("starts and names the topic when Kafka refuses only that topic", async () => {
    const { module, steps, destination } = setup((topic) =>
      topic === CONFIG_CHANGES_TOPIC
        ? Promise.reject(new ProtocolError("TOPIC_AUTHORIZATION_FAILED"))
        : Promise.resolve(METADATA),
    );

    await startAndStop(module);

    expect(steps).toContain("run started");
    expect(destination.entries()).toContainEqual(
      expect.objectContaining({
        topic: CONFIG_CHANGES_TOPIC,
        msg: "Kafka refuses this topic; its events wait until the right is granted",
      }),
    );
  });

  it("finishes the run before it closes Kafka and then the database", async () => {
    const { module, steps } = setup(() => Promise.resolve(METADATA));

    await startAndStop(module);

    expect(steps).toEqual(["run started", "run finished", "Kafka closed", "database closed"]);
  });
});
