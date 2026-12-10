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
import type { Clock } from "./application/ports/services/clock.port.ts";
import type { EmailDeliveryTransaction } from "./application/ports/services/email-delivery-transaction.port.ts";
import type { EmailSender } from "./application/ports/services/email-sender.port.ts";
import { DeliverQueuedEmails } from "./application/use-cases/deliver-queued-emails.use-case.ts";
import { EmailComposer } from "./domain/services/email-composer.ts";
import { RetryPolicy } from "./domain/services/retry-policy.ts";
import { checkEmailWorkerPrivileges } from "./infrastructure/prisma/email-worker-privileges.check.ts";
import { PrismaEmailDeliveryTransaction } from "./infrastructure/prisma/prisma-email-delivery-transaction.ts";
import { SmtpEmailSender } from "./infrastructure/smtp/smtp-email-sender.ts";
import { DeliverQueuedEmailsJob } from "./interface/jobs/deliver-queued-emails.job.ts";

export interface EmailDeliveryModuleOptions {
  config: EmailWorkerConfig;
  /** Test only: replaces the SMTP sender. */
  sender?: EmailSender;
}

// The longest wait between batches after failures in a row (the database down, for example).
const MAX_BACKOFF_MS = 60_000;

const EMAIL_PRISMA = Symbol("EmailWorkerPrismaClient");
const CLOCK = Symbol("Clock");
const EMAIL_SENDER = Symbol("EmailSender");
const EMAIL_DELIVERY_TRANSACTION = Symbol("EmailDeliveryTransaction");

/**
 * The email worker: checks its database login, then runs the poll loop until shutdown.
 * Built with `register`, which takes the worker's own config (no CONFIG token, no API secrets).
 */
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

  static register(options: EmailDeliveryModuleOptions): DynamicModule {
    const { config } = options;
    return {
      module: EmailDeliveryModule,
      providers: [
        {
          provide: EMAIL_PRISMA,
          useFactory: (): PrismaClient =>
            createPrismaClient(config.EMAIL_WORKER_DATABASE_URL.reveal()),
        },
        { provide: CLOCK, useFactory: (): Clock => new SystemClock() },
        {
          provide: EMAIL_SENDER,
          useFactory: (): EmailSender =>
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
          useFactory: (prisma: PrismaClient): EmailDeliveryTransaction =>
            new PrismaEmailDeliveryTransaction(prisma, {
              payloadKey: emailPayloadKeyBytes(config),
              dashboardOrigin: config.DASHBOARD_ORIGIN,
            }),
          inject: [EMAIL_PRISMA],
        },
        {
          provide: DeliverQueuedEmails,
          useFactory: (
            transaction: EmailDeliveryTransaction,
            sender: EmailSender,
            clock: Clock,
          ): DeliverQueuedEmails =>
            new DeliverQueuedEmails({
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
          useFactory: (deliverQueuedEmails: DeliverQueuedEmails, logger: Logger) =>
            new DeliverQueuedEmailsJob({
              deliverQueuedEmails,
              logger,
              settings: {
                batchSize: config.EMAIL_BATCH_SIZE,
                pollIntervalMs: config.EMAIL_POLL_INTERVAL_MS,
                maxBackoffMs: MAX_BACKOFF_MS,
              },
            }),
          inject: [DeliverQueuedEmails, LOGGER],
        },
      ],
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    // Security: no email is claimed before both checks pass. Any failure, an unreachable
    // database included, rejects startup (fail closed; the orchestrator restarts the worker).
    await checkDatabaseRole(this.#prisma);
    await checkEmailWorkerPrivileges(this.#prisma);
    this.#job.start();
    this.#logger.info("Email worker started");
  }

  // Before Prisma disconnects: stop claiming and let the email in flight finish.
  async beforeApplicationShutdown(): Promise<void> {
    await this.#job.stop();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#prisma.$disconnect();
  }
}
