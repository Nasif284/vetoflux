import { NestFactory } from "@nestjs/core";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { Logger } from "@vetoflux/logger";
import { AppModule } from "./app.module.ts";
import type { S4Config } from "./config.ts";
import { buildIdentity } from "./modules/identity/identity.module.ts";
import { configureHttpApp, createFastifyAdapter } from "./shared/http/http-app.ts";

/**
 * Builds S4, ready but not listening. main.ts and the end-to-end test both use it, so the test
 * runs the exact app production runs. `app.close()` releases the database pool.
 */
export async function createApp(options: {
  config: S4Config;
  logger: Logger;
}): Promise<NestFastifyApplication> {
  const { config, logger } = options;
  const identity = buildIdentity({
    databaseUrl: config.databaseUrl,
    dashboardOrigin: config.dashboardOrigin,
    apiPublicUrl: config.apiPublicUrl,
    jwtSigningKey: config.jwtSigningKey,
    emailPayloadKey: config.emailPayloadKey,
    logger,
  });

  try {
    const app = await NestFactory.create<NestFastifyApplication>(
      AppModule.register(identity, { dashboardOrigin: config.dashboardOrigin }),
      createFastifyAdapter({ logger, trustedProxies: config.trustedProxies }),
    );
    // Nest's own console logger writes plain text without redaction: keep only problems.
    // (A dependency-injection error above makes Nest exit the process with code 1: closed.)
    app.useLogger(["error", "warn"]);
    await configureHttpApp(app, { logger, dashboardOrigin: config.dashboardOrigin });
    await app.init();
    return app;
  } catch (error) {
    await identity.close();
    throw error;
  }
}
