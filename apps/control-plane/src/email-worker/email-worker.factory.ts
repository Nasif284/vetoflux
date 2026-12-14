import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createLogger } from "@vetoflux/logger";
import { EmailWorkerModule, type EmailWorkerOverrides } from "./email-worker.module.ts";
import type { EmailWorkerConfig } from "../shared/infrastructure/config/email-worker-config.ts";
import { PinoNestLogger } from "../shared/infrastructure/logging/pino-nest-logger.ts";
import { S4_REDACT_PATHS } from "../shared/infrastructure/logging/redact-paths.ts";

export type { EmailWorkerOverrides } from "./email-worker.module.ts";

/**
 * Builds and starts the email worker (spec §3.8): an application context without HTTP. Rejects
 * when the database login is wrong or unreachable, before any email is claimed. `close()` stops
 * the poll loop after the email in flight.
 */
export async function createEmailWorker(
  config: EmailWorkerConfig,
  overrides: EmailWorkerOverrides = {},
): Promise<INestApplicationContext> {
  const logger = createLogger({
    service: "email-worker",
    level: config.LOG_LEVEL,
    extraRedactPaths: S4_REDACT_PATHS,
    destination: overrides.logDestination,
  });
  // abortOnError false: a DI error throws, so the caller exits with a logged reason instead of
  // Nest calling process.abort(). The redacting logger from the start, as in createApp.
  const app = await NestFactory.createApplicationContext(
    EmailWorkerModule.forRoot(config, logger, overrides),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class; a literal is how it is meant to be called.
    { logger: new PinoNestLogger(logger), abortOnError: false },
  );
  try {
    // Runs the startup checks, then starts the poll loop (EmailDeliveryModule).
    await app.init();
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
