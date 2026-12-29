import {
  Inject,
  Module,
  type BeforeApplicationShutdown,
  type DynamicModule,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { LocalKeyEncryptionKey } from "@vetoflux/crypto";
import type { Logger } from "@vetoflux/logger";
import type { Redis } from "ioredis";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import {
  publisherKeyBytes,
  type ConfigPublisherConfig,
} from "../../shared/infrastructure/config/config-publisher-config.ts";
import { LOGGER } from "../../shared/infrastructure/logging/logger.module.ts";
import { checkDatabaseRole } from "../../shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../shared/infrastructure/prisma/prisma-client.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import type { IConfigPublishTransaction } from "./application/ports/services/config-publish-transaction.port.ts";
import type { IConfigStore } from "./application/ports/services/config-store.port.ts";
import {
  APPLY_PENDING_REVOCATIONS,
  type IApplyPendingRevocations,
} from "./application/ports/use-cases/apply-pending-revocations.use-case.port.ts";
import {
  PUBLISH_PENDING_CONFIG,
  type IPublishPendingConfig,
} from "./application/ports/use-cases/publish-pending-config.use-case.port.ts";
import {
  RECONCILE_PUBLISHED_CONFIG,
  type IReconcilePublishedConfig,
} from "./application/ports/use-cases/reconcile-published-config.use-case.port.ts";
import { ApplyPendingRevocationsUseCase } from "./application/use-cases/apply-pending-revocations.use-case.ts";
import { PublishPendingConfigUseCase } from "./application/use-cases/publish-pending-config.use-case.ts";
import { ReconcilePublishedConfigUseCase } from "./application/use-cases/reconcile-published-config.use-case.ts";
import { BundleContentRules } from "./domain/services/bundle-content-rules.ts";
import { checkConfigPublisherPrivileges } from "./infrastructure/repositories/prisma/config-publisher-privileges.check.ts";
import { EnvelopeCredentialResealer } from "./infrastructure/services/crypto/envelope-credential-resealer.ts";
import { PrismaConfigPublishTransaction } from "./infrastructure/services/prisma/prisma-config-publish-transaction.ts";
import { ProtobufBundleEncoder } from "./infrastructure/services/protobuf/protobuf-bundle-encoder.ts";
import { createRedisClient } from "./infrastructure/services/redis/redis-client.ts";
import { RedisConfigStore } from "./infrastructure/services/redis/redis-config-store.ts";
import { PublishPendingConfigJob } from "./interface/jobs/publish-pending-config.job.ts";
import { ReconcilePublishedConfigJob } from "./interface/jobs/reconcile-published-config.job.ts";

export interface IConfigPublishModuleOptions {
  config: ConfigPublisherConfig;
}

const WRITE_BUDGET_MS = 4_000;
const MAX_BACKOFF_MS = 30_000;
const MAX_WORKSPACE_BACKOFF_MS = 5 * 60_000;
const MAX_CONNECTIONS = 4;
const QUERY_TIMEOUT_MS = 5_000;
const MAX_CONNECTION_AGE_SECONDS = 60;

const PUBLISHER_PRISMA = Symbol("ConfigPublisherPrismaClient");
const PUBLISHER_REDIS = Symbol("ConfigPublisherRedisClient");
const CONFIG_PUBLISH_TRANSACTION = Symbol("ConfigPublishTransaction");
const REDIS_CONFIG_STORE = Symbol("ConfigStore");

export function publishTimeLimits(commandTimeoutMs: number): {
  writeBudgetMs: number;
  transactionTimeoutMs: number;
} {
  // Security: the lock outlives the last clean-up command, so it never deletes another's bundle.
  const transactionTimeoutMs = 2 * WRITE_BUDGET_MS + 2 * commandTimeoutMs + 1_000;
  return { writeBudgetMs: WRITE_BUDGET_MS, transactionTimeoutMs };
}

@Module({})
export class ConfigPublishModule
  implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown
{
  readonly #prisma: PrismaClient;
  readonly #redis: Redis;
  readonly #store: RedisConfigStore;
  readonly #publishJob: PublishPendingConfigJob;
  readonly #reconcileJob: ReconcilePublishedConfigJob;
  readonly #logger: Logger;

  constructor(
    @Inject(PUBLISHER_PRISMA) prisma: PrismaClient,
    @Inject(PUBLISHER_REDIS) redis: Redis,
    @Inject(REDIS_CONFIG_STORE) store: RedisConfigStore,
    @Inject(PublishPendingConfigJob) publishJob: PublishPendingConfigJob,
    @Inject(ReconcilePublishedConfigJob) reconcileJob: ReconcilePublishedConfigJob,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.#prisma = prisma;
    this.#redis = redis;
    this.#store = store;
    this.#publishJob = publishJob;
    this.#reconcileJob = reconcileJob;
    this.#logger = logger;
  }

  static register({ config }: IConfigPublishModuleOptions): DynamicModule {
    const limits = publishTimeLimits(config.REDIS_COMMAND_TIMEOUT_MS);
    return {
      module: ConfigPublishModule,
      providers: [
        {
          provide: PUBLISHER_PRISMA,
          useFactory: (): PrismaClient =>
            createPrismaClient(config.CONFIG_PUBLISHER_DATABASE_URL.reveal(), {
              maxConnections: MAX_CONNECTIONS,
              queryTimeoutMs: QUERY_TIMEOUT_MS,
              idleInTransactionTimeoutMs: limits.transactionTimeoutMs,
              maxConnectionAgeSeconds: MAX_CONNECTION_AGE_SECONDS,
            }),
        },
        {
          provide: PUBLISHER_REDIS,
          useFactory: (): Redis =>
            createRedisClient({
              url: config.REDIS_URL,
              username: config.REDIS_USERNAME,
              password: config.REDIS_PASSWORD.reveal(),
              commandTimeoutMs: config.REDIS_COMMAND_TIMEOUT_MS,
            }),
        },
        {
          provide: CONFIG_PUBLISH_TRANSACTION,
          useFactory: (prisma: PrismaClient): IConfigPublishTransaction =>
            new PrismaConfigPublishTransaction(prisma, { timeoutMs: limits.transactionTimeoutMs }),
          inject: [PUBLISHER_PRISMA],
        },
        {
          provide: REDIS_CONFIG_STORE,
          useFactory: (redis: Redis): RedisConfigStore => new RedisConfigStore(redis),
          inject: [PUBLISHER_REDIS],
        },
        {
          provide: APPLY_PENDING_REVOCATIONS,
          useFactory: (
            transaction: IConfigPublishTransaction,
            store: IConfigStore,
          ): IApplyPendingRevocations =>
            new ApplyPendingRevocationsUseCase({ transaction, store, clock: new SystemClock() }),
          inject: [CONFIG_PUBLISH_TRANSACTION, REDIS_CONFIG_STORE],
        },
        {
          provide: PUBLISH_PENDING_CONFIG,
          useFactory: (
            transaction: IConfigPublishTransaction,
            store: IConfigStore,
          ): IPublishPendingConfig =>
            new PublishPendingConfigUseCase({
              transaction,
              store,
              resealer: new EnvelopeCredentialResealer({
                stored: new LocalKeyEncryptionKey(
                  config.LOCAL_KMS_KEY_ID,
                  publisherKeyBytes(config, "LOCAL_KMS_KEY"),
                ),
                gateway: new LocalKeyEncryptionKey(
                  config.GATEWAY_LOCAL_KMS_KEY_ID,
                  publisherKeyBytes(config, "GATEWAY_LOCAL_KMS_KEY"),
                ),
              }),
              encoder: new ProtobufBundleEncoder(),
              rules: new BundleContentRules(),
              clock: new SystemClock(),
              writeBudgetMs: limits.writeBudgetMs,
            }),
          inject: [CONFIG_PUBLISH_TRANSACTION, REDIS_CONFIG_STORE],
        },
        {
          provide: RECONCILE_PUBLISHED_CONFIG,
          useFactory: (
            transaction: IConfigPublishTransaction,
            store: IConfigStore,
          ): IReconcilePublishedConfig =>
            new ReconcilePublishedConfigUseCase({ transaction, store, clock: new SystemClock() }),
          inject: [CONFIG_PUBLISH_TRANSACTION, REDIS_CONFIG_STORE],
        },
        {
          provide: PublishPendingConfigJob,
          useFactory: (
            applyPendingRevocations: IApplyPendingRevocations,
            publishPendingConfig: IPublishPendingConfig,
            logger: Logger,
          ) =>
            new PublishPendingConfigJob({
              applyPendingRevocations,
              publishPendingConfig,
              logger,
              settings: {
                pollIntervalMs: config.CONFIG_PUBLISH_POLL_INTERVAL_MS,
                maxBackoffMs: MAX_BACKOFF_MS,
                maxWorkspaceBackoffMs: MAX_WORKSPACE_BACKOFF_MS,
              },
            }),
          inject: [APPLY_PENDING_REVOCATIONS, PUBLISH_PENDING_CONFIG, LOGGER],
        },
        {
          provide: ReconcilePublishedConfigJob,
          useFactory: (reconcilePublishedConfig: IReconcilePublishedConfig, logger: Logger) =>
            new ReconcilePublishedConfigJob({
              reconcilePublishedConfig,
              logger,
              settings: { intervalMs: config.CONFIG_RECONCILE_INTERVAL_MS },
            }),
          inject: [RECONCILE_PUBLISHED_CONFIG, LOGGER],
        },
      ],
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    await checkDatabaseRole(this.#prisma);
    await checkConfigPublisherPrivileges(this.#prisma);
    await this.#connectRedis();
    this.#reconcileJob.start();
    this.#publishJob.start();
    this.#logger.info("Config publisher started");
  }

  async beforeApplicationShutdown(): Promise<void> {
    await Promise.all([this.#publishJob.stop(), this.#reconcileJob.stop()]);
  }

  async onApplicationShutdown(): Promise<void> {
    this.#redis.disconnect();
    await this.#prisma.$disconnect();
  }

  async #connectRedis(): Promise<void> {
    this.#redis.on("error", (error: NodeJS.ErrnoException) => {
      // Security: only the code, because ioredis errors can carry a command and its arguments.
      this.#logger.error({ error_code: error.code ?? error.name }, "Redis connection failed");
    });
    try {
      await this.#redis.connect();
      await this.#store.prepare();
    } catch (error) {
      // A login without its rights could never publish, so it stops the start instead.
      if (await this.#store.isReachable()) {
        throw error;
      }
      this.#logger.warn("Redis is not reachable yet; the client keeps trying");
    }
  }
}
