import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createLogger } from "@vetoflux/logger";
import { EmailWorkerModule, type IEmailWorkerOverrides } from "./email-worker.module.ts";
import type { EmailWorkerConfig } from "../shared/infrastructure/config/email-worker-config.ts";
import { PinoNestLogger } from "../shared/infrastructure/logging/pino-nest-logger.ts";
import { S4_REDACT_PATHS } from "../shared/infrastructure/logging/redact-paths.ts";

export type { IEmailWorkerOverrides } from "./email-worker.module.ts";

export async function createEmailWorker(
  config: EmailWorkerConfig,
  overrides: IEmailWorkerOverrides = {},
): Promise<INestApplicationContext> {
  const logger = createLogger({
    service: "email-worker",
    level: config.LOG_LEVEL,
    extraRedactPaths: S4_REDACT_PATHS,
    destination: overrides.logDestination,
  });
  const app = await NestFactory.createApplicationContext(
    EmailWorkerModule.forRoot(config, logger, overrides),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class; a literal is how it is meant to be called.
    { logger: new PinoNestLogger(logger), abortOnError: false },
  );
  try {
    await app.init();
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
