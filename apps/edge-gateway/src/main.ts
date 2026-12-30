import { createLogger } from "@vetoflux/logger";
import { loadEdgeGatewayConfig } from "./infrastructure/config/edge-gateway-config.ts";
import { createEdgeGateway } from "./main.wiring.ts";

const SERVICE = "edge-gateway";
// On top of the grace time for open requests: closing the server and the connections.
const CLOSE_MS = 5_000;

async function main(): Promise<void> {
  const config = loadEdgeGatewayConfig(process.env);
  const logger = createLogger({ service: SERVICE, level: config.LOG_LEVEL });
  logger.info({ config }, "edge-gateway starting");
  const gateway = createEdgeGateway(config, logger);

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, "shutting down");
    const deadlineMs = config.SHUTDOWN_GRACE_MS + CLOSE_MS;
    setTimeout(() => {
      logger.error({ deadline_ms: deadlineMs }, "shutdown deadline passed; exiting");
      process.exit(1);
    }, deadlineMs).unref();

    gateway.stop().then(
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
    await gateway.start();
  } catch (error) {
    await gateway.stop();
    throw error;
  }
  logger.info({ host: config.HOST, port: config.PORT }, "edge-gateway listening");
}

main().catch((error: unknown) => {
  createLogger({ service: SERVICE, level: "info" }).fatal(
    { err: error },
    "edge-gateway failed to start",
  );
  process.exitCode = 1;
});
