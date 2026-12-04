// Composition root for S4: read config, build the app, listen. Nothing else happens here.
import "reflect-metadata";
import { ConfigError } from "@vetoflux/config";
import { createLogger } from "@vetoflux/logger";
import { loadS4Config, S4_REDACT_PATHS, type S4Config } from "./config.ts";
import { createApp } from "./create-app.ts";

const SERVICE = "control-plane";

async function main(): Promise<void> {
  // Used until config is read, so start-up problems still go through redaction.
  const bootLogger = createLogger({
    service: SERVICE,
    level: "info",
    extraRedactPaths: S4_REDACT_PATHS,
  });

  let config: S4Config;
  try {
    config = loadS4Config(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      // Variable names and rules only, never values. Exit before listening (spec §10).
      bootLogger.fatal({ problems: error.problems }, "invalid configuration");
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const logger = createLogger({
    service: SERVICE,
    level: config.logLevel,
    extraRedactPaths: S4_REDACT_PATHS,
  });
  try {
    const app = await createApp({ config, logger });
    // SIGTERM and SIGINT close the app, which closes the database pool.
    app.enableShutdownHooks();
    await app.listen({ port: config.port, host: config.host });
    logger.info({ port: config.port, host: config.host }, "control-plane listening");
  } catch (error) {
    logger.fatal({ err: error }, "control-plane failed to start");
    process.exitCode = 1;
  }
}

await main();
