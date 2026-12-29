import { createLogger } from "@vetoflux/logger";
import { createOutboxRelay } from "./outbox-relay.factory.ts";
import { loadOutboxRelayConfig } from "../shared/infrastructure/config/outbox-relay-config.ts";
import { S4_REDACT_PATHS } from "../shared/infrastructure/logging/redact-paths.ts";
import { startShutdownDeadline } from "../shared/infrastructure/system/shutdown-deadline.ts";

const SERVICE = "outbox-relay";

async function main(): Promise<void> {
  const config = loadOutboxRelayConfig(process.env);
  const logger = createLogger({
    service: SERVICE,
    level: config.LOG_LEVEL,
    extraRedactPaths: S4_REDACT_PATHS,
  });
  logger.info({ config }, "outbox relay starting");
  const relay = await createOutboxRelay(config);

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
    relay.close().then(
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
  createLogger({ service: SERVICE, level: "info", extraRedactPaths: S4_REDACT_PATHS }).fatal(
    { err: error },
    "outbox relay failed to start",
  );
  process.exitCode = 1;
});
