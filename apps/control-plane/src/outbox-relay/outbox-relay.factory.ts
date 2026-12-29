import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createLogger } from "@vetoflux/logger";
import type { OutboxRelayConfig } from "../shared/infrastructure/config/outbox-relay-config.ts";
import { PinoNestLogger } from "../shared/infrastructure/logging/pino-nest-logger.ts";
import { S4_REDACT_PATHS } from "../shared/infrastructure/logging/redact-paths.ts";
import { OutboxRelayModule } from "./outbox-relay.module.ts";

export interface IOutboxRelayOverrides {
  logDestination?: { write(line: string): void };
}

export async function createOutboxRelay(
  config: OutboxRelayConfig,
  overrides: IOutboxRelayOverrides = {},
): Promise<INestApplicationContext> {
  const logger = createLogger({
    service: "outbox-relay",
    level: config.LOG_LEVEL,
    extraRedactPaths: S4_REDACT_PATHS,
    destination: overrides.logDestination,
  });
  const app = await NestFactory.createApplicationContext(
    OutboxRelayModule.forRoot(config, logger),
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
