import {
  Inject,
  Module,
  type BeforeApplicationShutdown,
  type DynamicModule,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type { Logger } from "@vetoflux/logger";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import type { EmailWorkerConfig } from "../../shared/infrastructure/config/email-worker-config.ts";
import { LOGGER } from "../../shared/infrastructure/logging/logger.module.ts";
import { checkDatabaseRole } from "../../shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../shared/infrastructure/prisma/prisma-client.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import type { IRetentionRepository } from "./application/ports/repositories/retention.repository.port.ts";
import type { IClock } from "./application/ports/services/clock.port.ts";
import { PurgeExpiredRowsUseCase } from "./application/use-cases/purge-expired-rows.use-case.ts";
import {
  PURGE_EXPIRED_ROWS,
  type IPurgeExpiredRows,
} from "./application/ports/use-cases/purge-expired-rows.use-case.port.ts";
import { RetentionPolicy } from "./domain/services/retention-policy.ts";
import { PrismaRetentionRepository } from "./infrastructure/repositories/prisma-retention.repository.ts";
import { PurgeExpiredRowsJob } from "./interface/jobs/purge-expired-rows.job.ts";

export interface IRetentionModuleOptions {
  config: EmailWorkerConfig;
}

const INTERVAL_MS = 60 * 60 * 1000;
const BATCH_SIZE = 1_000;
const MAX_CONNECTIONS = 2;

const RETENTION_PRISMA = Symbol("RetentionPrismaClient");
const CLOCK = Symbol("Clock");
const RETENTION_REPOSITORY = Symbol("RetentionRepository");

@Module({})
export class RetentionModule
  implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown
{
  readonly #prisma: PrismaClient;
  readonly #job: PurgeExpiredRowsJob;
  readonly #logger: Logger;

  constructor(
    @Inject(RETENTION_PRISMA) prisma: PrismaClient,
    @Inject(PurgeExpiredRowsJob) job: PurgeExpiredRowsJob,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.#prisma = prisma;
    this.#job = job;
    this.#logger = logger;
  }

  static register(options: IRetentionModuleOptions): DynamicModule {
    const { config } = options;
    return {
      module: RetentionModule,
      providers: [
        {
          provide: RETENTION_PRISMA,
          useFactory: (): PrismaClient =>
            createPrismaClient(config.EMAIL_WORKER_DATABASE_URL.reveal(), {
              maxConnections: MAX_CONNECTIONS,
            }),
        },
        { provide: CLOCK, useFactory: (): IClock => new SystemClock() },
        {
          provide: RETENTION_REPOSITORY,
          useFactory: (prisma: PrismaClient): IRetentionRepository =>
            new PrismaRetentionRepository(prisma),
          inject: [RETENTION_PRISMA],
        },
        {
          provide: PURGE_EXPIRED_ROWS,
          useFactory: (retention: IRetentionRepository, clock: IClock): IPurgeExpiredRows =>
            new PurgeExpiredRowsUseCase({ retention, policy: new RetentionPolicy(), clock }),
          inject: [RETENTION_REPOSITORY, CLOCK],
        },
        {
          provide: PurgeExpiredRowsJob,
          useFactory: (purgeExpiredRows: IPurgeExpiredRows, logger: Logger): PurgeExpiredRowsJob =>
            new PurgeExpiredRowsJob({
              purgeExpiredRows,
              logger,
              settings: { intervalMs: INTERVAL_MS, batchSize: BATCH_SIZE },
            }),
          inject: [PURGE_EXPIRED_ROWS, LOGGER],
        },
      ],
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    await checkDatabaseRole(this.#prisma);
    this.#job.start();
    this.#logger.info("Clean-up job started");
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.#job.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#prisma.$disconnect();
  }
}
