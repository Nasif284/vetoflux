import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createLogger } from "@vetoflux/logger";
import type { ConfigPublisherConfig } from "../shared/infrastructure/config/config-publisher-config.ts";
import { PinoNestLogger } from "../shared/infrastructure/logging/pino-nest-logger.ts";
import { S4_REDACT_PATHS } from "../shared/infrastructure/logging/redact-paths.ts";
import { ConfigPublisherModule } from "./config-publisher.module.ts";

export interface IConfigPublisherOverrides {
  logDestination?: { write(line: string): void };
}

export async function createConfigPublisher(
  config: ConfigPublisherConfig,
  overrides: IConfigPublisherOverrides = {},
): Promise<INestApplicationContext> {
  const logger = createLogger({
    service: "config-publisher",
    level: config.LOG_LEVEL,
    extraRedactPaths: S4_REDACT_PATHS,
    destination: overrides.logDestination,
  });
  const app = await NestFactory.createApplicationContext(
    ConfigPublisherModule.forRoot(config, logger),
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
