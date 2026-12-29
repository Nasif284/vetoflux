import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { RYUK_IMAGE } from "../postgres/postgres-image.ts";
import { DEFAULT_STARTUP_TIMEOUT_MS } from "../postgres/start-postgres-options.ts";
import {
  CONTAINER_LABEL,
  DOCKER_UNAVAILABLE_MESSAGE,
  SESSION_ID,
  SESSION_LABEL,
} from "../postgres/start-postgres.ts";
import { KAFKA_IMAGE } from "./kafka-image.ts";
import { TcpForwarder } from "./tcp-forwarder.ts";

export interface IStartedKafka {
  /** `localhost:<port>`, the address the broker also advertises. */
  readonly bootstrapServer: string;
  createTopic(name: string, options: { partitions: number }): Promise<void>;
  topicNames(): Promise<string[]>;
  /** An outage as clients see it; the broker keeps running. */
  disconnect(): Promise<void>;
  reconnect(): Promise<void>;
  stop(): Promise<void>;
}

const CLIENT_PORT = 9092;
const INTERNAL_PORT = 9094;
const TOPICS_COMMAND = [
  "/opt/kafka/bin/kafka-topics.sh",
  "--bootstrap-server",
  `localhost:${String(INTERNAL_PORT)}`,
];
const TOPIC_NAME = /^[a-zA-Z0-9._-]{1,249}$/;
const NO_RUNTIME_MESSAGE = "Could not find a working container runtime strategy";

export async function startKafka(): Promise<IStartedKafka> {
  if (process.env["TESTCONTAINERS_RYUK_DISABLED"] === "true") {
    throw new Error("startKafka: TESTCONTAINERS_RYUK_DISABLED is set; the reaper must stay on");
  }

  // Security: pins the reaper image by digest; testcontainers would pull it by tag.
  process.env.RYUK_CONTAINER_IMAGE = RYUK_IMAGE;

  // Clients reconnect to the advertised address, so its port must be known before the start.
  const forwarder = await TcpForwarder.open();
  const bootstrapServer = `localhost:${String(forwarder.port)}`;
  const started = await startContainer(kafkaContainer(bootstrapServer)).catch(
    async (error: unknown) => {
      await forwarder.close();
      throw error;
    },
  );
  forwarder.forwardTo(started.getHost(), started.getMappedPort(CLIENT_PORT));

  let stopping: Promise<void> | undefined;
  return {
    bootstrapServer,
    createTopic: (name, options) => createTopic(started, name, options.partitions),
    topicNames: async () => (await runTopics(started, ["--list"])).split("\n").filter(Boolean),
    disconnect: () => forwarder.disconnect(),
    reconnect: () => forwarder.reconnect(),
    stop(): Promise<void> {
      stopping ??= Promise.all([forwarder.close(), started.stop()]).then(() => undefined);
      return stopping;
    },
  };
}

function kafkaContainer(advertised: string): GenericContainer {
  const client = String(CLIENT_PORT);
  const internal = String(INTERNAL_PORT);
  return new GenericContainer(KAFKA_IMAGE)
    .withLabels({ [CONTAINER_LABEL]: "kafka", [SESSION_LABEL]: SESSION_ID })
    .withEnvironment({
      KAFKA_NODE_ID: "1",
      KAFKA_PROCESS_ROLES: "broker,controller",
      KAFKA_LISTENERS: `CLIENT://:${client},INTERNAL://:${internal},CONTROLLER://:9093`,
      KAFKA_ADVERTISED_LISTENERS: `CLIENT://${advertised},INTERNAL://localhost:${internal}`,
      KAFKA_INTER_BROKER_LISTENER_NAME: "INTERNAL",
      KAFKA_CONTROLLER_LISTENER_NAMES: "CONTROLLER",
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP:
        "CONTROLLER:PLAINTEXT,CLIENT:PLAINTEXT,INTERNAL:PLAINTEXT",
      KAFKA_CONTROLLER_QUORUM_VOTERS: "1@localhost:9093",
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: "1",
      KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: "1",
      KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: "1",
      KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS: "0",
      // Off, as in docker-compose.yml, so tests see what a missing topic really does.
      KAFKA_AUTO_CREATE_TOPICS_ENABLE: "false",
    })
    .withExposedPorts(CLIENT_PORT)
    .withWaitStrategy(Wait.forLogMessage("Kafka Server started"))
    .withStartupTimeout(DEFAULT_STARTUP_TIMEOUT_MS);
}

async function createTopic(
  container: StartedTestContainer,
  name: string,
  partitions: number,
): Promise<void> {
  if (!TOPIC_NAME.test(name)) {
    throw new Error("startKafka: invalid topic name");
  }
  if (!Number.isInteger(partitions) || partitions < 1) {
    throw new Error("startKafka: partitions must be a whole number of at least 1");
  }
  await runTopics(container, ["--create", "--topic", name, "--partitions", String(partitions)]);
}

async function runTopics(container: StartedTestContainer, args: string[]): Promise<string> {
  const { exitCode, stdout, output } = await container.exec([...TOPICS_COMMAND, ...args]);
  if (exitCode !== 0) {
    throw new Error(`startKafka: kafka-topics.sh failed: ${output.trim()}`);
  }
  return stdout;
}

async function startContainer(container: GenericContainer): Promise<StartedTestContainer> {
  try {
    return await container.start();
  } catch (error) {
    // Fail with a clear message instead of skipping: security tests must never be silently skipped.
    if (error instanceof Error && error.message === NO_RUNTIME_MESSAGE) {
      throw new Error(DOCKER_UNAVAILABLE_MESSAGE, { cause: error });
    }
    throw error;
  }
}
