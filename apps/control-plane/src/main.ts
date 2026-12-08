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
  // Secret fields print as [redacted], so the whole config can be logged.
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
    // close() runs Nest's shutdown hooks: readiness turns 503, Fastify stops accepting and
    // lets in-flight requests finish, Prisma disconnects. Exit 0 once the event loop drains.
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
    // The database pool is already open; close it so the process can exit now.
    await app.close();
    throw error;
  }
}

main().catch((error: unknown) => {
  // Security: the error names variables or checks, never config values; the logger redacts.
  createLogger({
    service: "control-plane",
    level: "info",
    extraRedactPaths: S4_REDACT_PATHS,
  }).fatal({ err: error }, "control-plane failed to start");
  process.exitCode = 1;
});
