import { createLogger } from "@vetoflux/logger";
import { createEmailWorker } from "./email-worker.factory.ts";
import { loadEmailWorkerConfig } from "../shared/infrastructure/config/email-worker-config.ts";
import { S4_REDACT_PATHS } from "../shared/infrastructure/logging/redact-paths.ts";
import { startShutdownDeadline } from "../shared/infrastructure/system/shutdown-deadline.ts";

const SERVICE = "email-worker";

async function main(): Promise<void> {
  const config = loadEmailWorkerConfig(process.env);
  const logger = createLogger({
    service: SERVICE,
    level: config.LOG_LEVEL,
    extraRedactPaths: S4_REDACT_PATHS,
  });
  // Secret fields print as [redacted], so the whole config can be logged.
  logger.info({ config }, "email worker starting");
  // Rejects, before any email is claimed, when the login is wrong or the database unreachable.
  const worker = await createEmailWorker(config);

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
    // close() stops claiming, waits for the email in flight, then disconnects Prisma.
    worker.close().then(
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
}

main().catch((error: unknown) => {
  // Security: the error names variables or checks, never config values; the logger redacts.
  createLogger({ service: SERVICE, level: "info", extraRedactPaths: S4_REDACT_PATHS }).fatal(
    { err: error },
    "email worker failed to start",
  );
  process.exitCode = 1;
});
