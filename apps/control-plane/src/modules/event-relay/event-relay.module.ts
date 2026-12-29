import { hostname } from "node:os";
import {
  Inject,
  Module,
  type BeforeApplicationShutdown,
  type DynamicModule,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { CONFIG_CHANGES_TOPIC, TOOL_CHANGES_TOPIC } from "@vetoflux/events";
import type { Logger } from "@vetoflux/logger";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import type { OutboxRelayConfig } from "../../shared/infrastructure/config/outbox-relay-config.ts";
import { LOGGER } from "../../shared/infrastructure/logging/logger.module.ts";
import { checkDatabaseRole } from "../../shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../shared/infrastructure/prisma/prisma-client.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import type { IEventPublisher } from "./application/ports/services/event-publisher.port.ts";
import type { IEventRelayTransaction } from "./application/ports/services/event-relay-transaction.port.ts";
import {
  MEASURE_OUTBOX_BACKLOG,
  type IMeasureOutboxBacklog,
} from "./application/ports/use-cases/measure-outbox-backlog.use-case.port.ts";
import {
  RELAY_OUTBOX_EVENTS,
  type IRelayOutboxEvents,
} from "./application/ports/use-cases/relay-outbox-events.use-case.port.ts";
import { MeasureOutboxBacklogUseCase } from "./application/use-cases/measure-outbox-backlog.use-case.ts";
import { RelayOutboxEventsUseCase } from "./application/use-cases/relay-outbox-events.use-case.ts";
import { RelayFailureReasons } from "./domain/enums/relay-failure-reason.enum.ts";
import { EventRelayErrors } from "./domain/errors/event-relay.errors.ts";
import { checkOutboxRelayPrivileges } from "./infrastructure/repositories/prisma/outbox-relay-privileges.check.ts";
import { kafkaClientOptions } from "./infrastructure/services/kafka/kafka-client-options.ts";
import { KafkaEventPublisher } from "./infrastructure/services/kafka/kafka-event-publisher.ts";
import { PrismaEventRelayTransaction } from "./infrastructure/services/prisma/prisma-event-relay-transaction.ts";
import { ProtobufEnvelopeEncoder } from "./infrastructure/services/protobuf/protobuf-envelope-encoder.ts";
import { RelayOutboxEventsJob } from "./interface/jobs/relay-outbox-events.job.ts";

export interface IEventRelayModuleOptions {
  config: OutboxRelayConfig;
}

const TOPICS = [CONFIG_CHANGES_TOPIC, TOOL_CHANGES_TOPIC];
const MAX_EVENTS_PER_RUN = 50;
const SEND_BUDGET_MS = 5_000;
// Room for a claim, a load and a stamp that each take the whole query timeout.
const DATABASE_MARGIN_MS = 15_000;
const MAX_BACKOFF_MS = 30_000;
const MAX_STREAM_BACKOFF_MS = 5 * 60_000;
const MAX_CONNECTIONS = 2;
const QUERY_TIMEOUT_MS = 5_000;
const MAX_CONNECTION_AGE_SECONDS = 60;

const RELAY_PRISMA = Symbol("OutboxRelayPrismaClient");
const EVENT_RELAY_TRANSACTION = Symbol("EventRelayTransaction");

@Module({})
export class EventRelayModule
  implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown
{
  readonly #prisma: PrismaClient;
  readonly #publisher: KafkaEventPublisher;
  readonly #job: RelayOutboxEventsJob;
  readonly #logger: Logger;

  constructor(
    @Inject(RELAY_PRISMA) prisma: PrismaClient,
    @Inject(KafkaEventPublisher) publisher: KafkaEventPublisher,
    @Inject(RelayOutboxEventsJob) job: RelayOutboxEventsJob,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.#prisma = prisma;
    this.#publisher = publisher;
    this.#job = job;
    this.#logger = logger;
  }

  static register({ config }: IEventRelayModuleOptions): DynamicModule {
    // The stream's lock must outlive the last send, which may start just before the budget ends.
    const transactionTimeoutMs =
      SEND_BUDGET_MS + config.KAFKA_DELIVERY_TIMEOUT_MS + DATABASE_MARGIN_MS;
    return {
      module: EventRelayModule,
      providers: [
        {
          provide: RELAY_PRISMA,
          useFactory: (): PrismaClient =>
            createPrismaClient(config.OUTBOX_RELAY_DATABASE_URL.reveal(), {
              maxConnections: MAX_CONNECTIONS,
              queryTimeoutMs: QUERY_TIMEOUT_MS,
              idleInTransactionTimeoutMs: transactionTimeoutMs,
              maxConnectionAgeSeconds: MAX_CONNECTION_AGE_SECONDS,
            }),
        },
        {
          provide: KafkaEventPublisher,
          useFactory: () => new KafkaEventPublisher({ options: kafkaClientOptions(config) }),
        },
        {
          provide: EVENT_RELAY_TRANSACTION,
          useFactory: (prisma: PrismaClient): IEventRelayTransaction =>
            new PrismaEventRelayTransaction(prisma, { timeoutMs: transactionTimeoutMs }),
          inject: [RELAY_PRISMA],
        },
        {
          provide: RELAY_OUTBOX_EVENTS,
          useFactory: (
            transaction: IEventRelayTransaction,
            publisher: IEventPublisher,
          ): IRelayOutboxEvents =>
            new RelayOutboxEventsUseCase({
              transaction,
              encoder: new ProtobufEnvelopeEncoder({
                instanceId: hostname(),
                buildVersion: config.BUILD_VERSION,
              }),
              publisher,
              clock: new SystemClock(),
              maxEvents: MAX_EVENTS_PER_RUN,
              sendBudgetMs: SEND_BUDGET_MS,
            }),
          inject: [EVENT_RELAY_TRANSACTION, KafkaEventPublisher],
        },
        {
          provide: MEASURE_OUTBOX_BACKLOG,
          useFactory: (transaction: IEventRelayTransaction): IMeasureOutboxBacklog =>
            new MeasureOutboxBacklogUseCase({ transaction, clock: new SystemClock() }),
          inject: [EVENT_RELAY_TRANSACTION],
        },
        {
          provide: RelayOutboxEventsJob,
          useFactory: (
            relayOutboxEvents: IRelayOutboxEvents,
            measureOutboxBacklog: IMeasureOutboxBacklog,
            logger: Logger,
          ) =>
            new RelayOutboxEventsJob({
              relayOutboxEvents,
              measureOutboxBacklog,
              logger,
              settings: {
                pollIntervalMs: config.OUTBOX_RELAY_POLL_INTERVAL_MS,
                maxBackoffMs: MAX_BACKOFF_MS,
                maxStreamBackoffMs: MAX_STREAM_BACKOFF_MS,
              },
            }),
          inject: [RELAY_OUTBOX_EVENTS, MEASURE_OUTBOX_BACKLOG, LOGGER],
        },
      ],
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    await checkDatabaseRole(this.#prisma);
    await checkOutboxRelayPrivileges(this.#prisma);
    await this.#prepareKafka();
    this.#job.start();
    this.#logger.info("Outbox relay started");
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.#job.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#publisher.close();
    await this.#prisma.$disconnect();
  }

  async #prepareKafka(): Promise<void> {
    const { missingTopics, refusedTopics, failure } = await this.#publisher.prepare(TOPICS);
    if (failure === RelayFailureReasons.NOT_AUTHORIZED) {
      throw EventRelayErrors.kafkaAccessDenied();
    }
    if (failure === RelayFailureReasons.BROKER_NOT_LOCAL) {
      throw EventRelayErrors.brokerNotLocal();
    }
    if (failure !== null) {
      this.#logger.warn({ reason: failure }, "Kafka is not reachable yet; the relay keeps trying");
    }
    for (const topic of missingTopics) {
      this.#logger.error({ topic }, "Kafka topic is missing; its events wait until it exists");
    }
    for (const topic of refusedTopics) {
      this.#logger.error(
        { topic },
        "Kafka refuses this topic; its events wait until the right is granted",
      );
    }
  }
}
