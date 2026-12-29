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
import {
  emailPayloadKeyBytes,
  type EmailWorkerConfig,
} from "../../shared/infrastructure/config/email-worker-config.ts";
import { LOGGER } from "../../shared/infrastructure/logging/logger.module.ts";
import { checkDatabaseRole } from "../../shared/infrastructure/prisma/database-role.check.ts";
import { createPrismaClient } from "../../shared/infrastructure/prisma/prisma-client.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import type { IClock } from "./application/ports/services/clock.port.ts";
import type { IEmailDeliveryTransaction } from "./application/ports/services/email-delivery-transaction.port.ts";
import type { IEmailSender } from "./application/ports/services/email-sender.port.ts";
import { DeliverQueuedEmailsUseCase } from "./application/use-cases/deliver-queued-emails.use-case.ts";
import {
  DELIVER_QUEUED_EMAILS,
  type IDeliverQueuedEmails,
} from "./application/ports/use-cases/deliver-queued-emails.use-case.port.ts";
import { EmailComposer } from "./domain/services/email-composer.ts";
import { RetryPolicy } from "./domain/services/retry-policy.ts";
import { checkEmailWorkerPrivileges } from "./infrastructure/repositories/prisma/email-worker-privileges.check.ts";
import { PrismaEmailDeliveryTransaction } from "./infrastructure/repositories/prisma/prisma-email-delivery-transaction.ts";
import { SmtpEmailSender } from "./infrastructure/services/smtp/smtp-email-sender.ts";
import { DeliverQueuedEmailsJob } from "./interface/jobs/deliver-queued-emails.job.ts";

export interface IEmailDeliveryModuleOptions {
  config: EmailWorkerConfig;
  sender?: IEmailSender;
}

const MAX_BACKOFF_MS = 60_000;

const EMAIL_PRISMA = Symbol("EmailWorkerPrismaClient");
const CLOCK = Symbol("Clock");
const EMAIL_SENDER = Symbol("EmailSender");
const EMAIL_DELIVERY_TRANSACTION = Symbol("EmailDeliveryTransaction");

@Module({})
export class EmailDeliveryModule
  implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown
{
  readonly #prisma: PrismaClient;
  readonly #job: DeliverQueuedEmailsJob;
  readonly #logger: Logger;

  constructor(
    @Inject(EMAIL_PRISMA) prisma: PrismaClient,
    @Inject(DeliverQueuedEmailsJob) job: DeliverQueuedEmailsJob,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.#prisma = prisma;
    this.#job = job;
    this.#logger = logger;
  }

  static register(options: IEmailDeliveryModuleOptions): DynamicModule {
    const { config } = options;
    return {
      module: EmailDeliveryModule,
      providers: [
        {
          provide: EMAIL_PRISMA,
          useFactory: (): PrismaClient =>
            createPrismaClient(config.EMAIL_WORKER_DATABASE_URL.reveal()),
        },
        { provide: CLOCK, useFactory: (): IClock => new SystemClock() },
        {
          provide: EMAIL_SENDER,
          useFactory: (): IEmailSender =>
            options.sender ??
            new SmtpEmailSender({
              host: config.SMTP_HOST,
              port: config.SMTP_PORT,
              requireTls: config.SMTP_REQUIRE_TLS,
              auth:
                config.SMTP_USER === null || config.SMTP_PASSWORD === null
                  ? null
                  : { user: config.SMTP_USER.reveal(), pass: config.SMTP_PASSWORD.reveal() },
              from: { name: config.EMAIL_FROM_NAME, address: config.EMAIL_FROM },
            }),
        },
        {
          provide: EMAIL_DELIVERY_TRANSACTION,
          useFactory: (prisma: PrismaClient): IEmailDeliveryTransaction =>
            new PrismaEmailDeliveryTransaction(prisma, {
              payloadKey: emailPayloadKeyBytes(config),
              dashboardOrigin: config.DASHBOARD_ORIGIN,
            }),
          inject: [EMAIL_PRISMA],
        },
        {
          provide: DELIVER_QUEUED_EMAILS,
          useFactory: (
            transaction: IEmailDeliveryTransaction,
            sender: IEmailSender,
            clock: IClock,
          ): IDeliverQueuedEmails =>
            new DeliverQueuedEmailsUseCase({
              transaction,
              sender,
              composer: new EmailComposer(),
              retryPolicy: new RetryPolicy(),
              clock,
            }),
          inject: [EMAIL_DELIVERY_TRANSACTION, EMAIL_SENDER, CLOCK],
        },
        {
          provide: DeliverQueuedEmailsJob,
          useFactory: (deliverQueuedEmails: IDeliverQueuedEmails, logger: Logger) =>
            new DeliverQueuedEmailsJob({
              deliverQueuedEmails,
              logger,
              settings: {
                batchSize: config.EMAIL_BATCH_SIZE,
                pollIntervalMs: config.EMAIL_POLL_INTERVAL_MS,
                maxBackoffMs: MAX_BACKOFF_MS,
              },
            }),
          inject: [DELIVER_QUEUED_EMAILS, LOGGER],
        },
      ],
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    await checkDatabaseRole(this.#prisma);
    await checkEmailWorkerPrivileges(this.#prisma);
    this.#job.start();
    this.#logger.info("Email worker started");
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.#job.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#prisma.$disconnect();
  }
}
