import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { createLogger } from "@vetoflux/logger";
import type { AppOverrides } from "./app-overrides.ts";
import { AppModule } from "./app.module.ts";
import type { PrismaClient } from "./generated/prisma/client.ts";
import type { ControlPlaneConfig } from "./shared/infrastructure/config/control-plane-config.ts";
import { PinoNestLogger } from "./shared/infrastructure/logging/pino-nest-logger.ts";
import { S4_REDACT_PATHS } from "./shared/infrastructure/logging/redact-paths.ts";
import {
  checkDatabaseRole,
  DatabaseRoleError,
} from "./shared/infrastructure/prisma/database-role.check.ts";
import { PRISMA_CLIENT } from "./shared/infrastructure/prisma/prisma.module.ts";
import { newUuidV7 } from "./shared/infrastructure/system/uuidv7.ts";
import { checkRoutePolicy } from "./shared/interface/http/guards/route-policy.check.ts";
import { createConnectionDrainHooks } from "./shared/interface/http/hooks/connection-drain.hook.ts";
import { createRequestContextHook } from "./shared/interface/http/hooks/request-context.hook.ts";
import { createRequestLoggingHook } from "./shared/interface/http/hooks/request-logging.hook.ts";
import { securityHeadersHook } from "./shared/interface/http/hooks/security-headers.hook.ts";

export type { AppOverrides } from "./app-overrides.ts";

/**
 * Builds and initializes the S4 app without listening (spec §4.1). Rejects when a route's access
 * rules are broken or the database login could bypass row-level security.
 */
export async function createApp(
  config: ControlPlaneConfig,
  overrides: AppOverrides = {},
): Promise<NestFastifyApplication> {
  const logger = createLogger({
    service: "control-plane",
    level: config.LOG_LEVEL,
    extraRedactPaths: S4_REDACT_PATHS,
    destination: overrides.logDestination,
  });

  const adapter = new FastifyAdapter({
    bodyLimit: config.BODY_LIMIT_BYTES,
    // Security: trust only the first TRUST_PROXY_HOPS proxies, never `true`, so a client cannot
    // fake X-Forwarded-For. This is what a numeric trustProxy means; Fastify 5's types take a function.
    trustProxy: (_address: string, hop: number) => hop < config.TRUST_PROXY_HOPS,
    genReqId: () => newUuidV7(),
    requestIdHeader: false,
    // All logging goes through packages/logger; Fastify's own request log prints full URLs.
    logger: false,
    onProtoPoisoning: "error",
    onConstructorPoisoning: "error",
    return503OnClosing: true,
    requestTimeout: config.REQUEST_TIMEOUT_MS,
    connectionTimeout: config.REQUEST_TIMEOUT_MS,
    keepAliveTimeout: config.KEEP_ALIVE_TIMEOUT_MS,
    forceCloseConnections: "idle",
  });

  // abortOnError false: a DI error throws, so the caller exits with a logged reason instead of
  // Nest calling process.abort().
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(config, logger, overrides),
    adapter,
    { bufferLogs: true, abortOnError: false },
  );
  try {
    app.useLogger(new PinoNestLogger(logger));

    const fastify = app.getHttpAdapter().getInstance();
    // Order matters (spec §4.5): request ID first so every failure has one; security headers
    // before any route or error; CORS before the guards so a preflight needs no token.
    fastify.addHook("onRequest", createRequestContextHook(logger));
    fastify.addHook("onRequest", securityHeadersHook);
    await app.register(fastifyCors, {
      // A list, not a string: with a string the plugin sends that origin to every caller; with a
      // list it answers only a matching Origin, so other sites get no Access-Control-Allow-Origin.
      origin: [config.DASHBOARD_ORIGIN],
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["authorization", "content-type", "idempotency-key"],
      exposedHeaders: ["x-request-id", "retry-after"],
      maxAge: 600,
    });
    // Parsing only, no signing secret: sign-in seals its own cookies through packages/crypto.
    await app.register(fastifyCookie);
    fastify.addHook("onResponse", createRequestLoggingHook(logger));
    const drain = createConnectionDrainHooks();
    fastify.addHook("preClose", drain.preClose);
    fastify.addHook("onSend", drain.onSend);
    // A JSON API: Fastify's default text/plain parser is removed, so any other body type is
    // refused with 415 (mapped to 400) before it reaches a handler.
    fastify.removeContentTypeParser("text/plain");

    app.setGlobalPrefix("api/v1", { exclude: ["healthz", "readyz"] });
    app.enableShutdownHooks();

    await app.init();
    await fastify.ready();

    checkRoutePolicy(app);
    await checkDatabaseRoleAtStartup(app.get<PrismaClient>(PRISMA_CLIENT), logger);
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}

// F10: an unreachable database does not stop startup (readiness reports it, and the probe checks
// the role once connected). A reachable database with a login that bypasses RLS does.
async function checkDatabaseRoleAtStartup(
  prisma: PrismaClient,
  logger: ReturnType<typeof createLogger>,
): Promise<void> {
  try {
    await checkDatabaseRole(prisma);
  } catch (error) {
    if (error instanceof DatabaseRoleError) {
      throw error;
    }
    logger.warn({ err: error }, "Database not reachable at startup; reporting not ready");
  }
}
