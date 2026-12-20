import { createLogger, type Logger } from "@vetoflux/logger";
import { createApp } from "./app.factory.ts";
import { loadControlPlaneConfig } from "./shared/infrastructure/config/control-plane-config.ts";
import { LOGGER } from "./shared/infrastructure/logging/logger.module.ts";
import { S4_REDACT_PATHS } from "./shared/infrastructure/logging/redact-paths.ts";
import { startShutdownDeadline } from "./shared/infrastructure/system/shutdown-deadline.ts";

async function main(): Promise<void> {
  const config = loadControlPlaneConfig(process.env);
  const app = await createApp(config);
  const logger = app.get<Logger>(LOGGER);
  logger.info({ config }, "control-plane starting");

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, "shutting down");
    startShutdownDeadline(config.SHUTDOWN_GRACE_MS, () => {
      logger.error({ grace_ms: config.SHUTDOWN_GRACE_MS }, "shutdown deadline passed; exiting");
      process.exit(1);
    });

    app.close().then(
      () => {
        process.exitCode = 0;
      },
      (error: unknown) => {
        logger.error({ err: error }, "shutdown failed");
        process.exit(1);
      },
    );
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  try {
    await app.listen({ host: config.HOST, port: config.PORT });
  } catch (error) {
    await app.close();
    throw error;
  }
  logger.info({ host: config.HOST, port: config.PORT }, "control-plane listening");
}

main().catch((error: unknown) => {
  createLogger({
    service: "control-plane",
    level: "info",
    extraRedactPaths: S4_REDACT_PATHS,
  }).fatal({ err: error }, "control-plane failed to start");
  process.exitCode = 1;
});
