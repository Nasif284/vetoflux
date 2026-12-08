import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { createLogger } from "@vetoflux/logger";
import type { AppOverrides } from "./app-overrides.ts";
import { AppModule } from "./app.module.ts";
import type { PrismaClient } from "./generated/prisma/client.ts";
import {
  type ControlPlaneConfig,
  trustedProxies,
} from "./shared/infrastructure/config/control-plane-config.ts";
import { PinoNestLogger } from "./shared/infrastructure/logging/pino-nest-logger.ts";
import { S4_REDACT_PATHS } from "./shared/infrastructure/logging/redact-paths.ts";
import {
  checkDatabaseRole,
  DatabaseRoleError,
} from "./shared/infrastructure/prisma/database-role.check.ts";
import { PRISMA_CLIENT } from "./shared/infrastructure/prisma/prisma.module.ts";
import { newUuidV7 } from "./shared/infrastructure/system/uuidv7.ts";
import { createFrameworkErrorHandler } from "./shared/interface/http/filters/framework-error.handler.ts";
import { checkRoutePolicy } from "./shared/interface/http/guards/route-policy.check.ts";
import { checkRequestValidation } from "./shared/interface/http/pipes/request-validation.check.ts";
import { createConnectionDrainHooks } from "./shared/interface/http/hooks/connection-drain.hook.ts";
import { createRequestContextHook } from "./shared/interface/http/hooks/request-context.hook.ts";
import { createRequestLoggingHook } from "./shared/interface/http/hooks/request-logging.hook.ts";
import { securityHeadersHook } from "./shared/interface/http/hooks/security-headers.hook.ts";

export type { AppOverrides } from "./app-overrides.ts";

type FrameworkErrors = NonNullable<
  Extract<
    ConstructorParameters<typeof FastifyAdapter>[0],
    { frameworkErrors?: unknown }
  >["frameworkErrors"]
>;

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

  const proxies = trustedProxies(config);
  const handleFrameworkError: FrameworkErrors = createFrameworkErrorHandler(logger);
  const adapter = new FastifyAdapter({
    bodyLimit: config.BODY_LIMIT_BYTES,
    // Security: X-Forwarded-* is believed only from a peer inside TRUSTED_PROXY_CIDRS (the load
    // balancer). A hop count would trust any peer, including a client that reaches the pod directly.
    trustProxy: proxies.length > 0 ? proxies : false,
    frameworkErrors: handleFrameworkError,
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
    // bodyParser false: Nest would add JSON and form-urlencoded parsers. A form is a CORS
    // "simple" request any site can send with cookies, so only Fastify's own JSON parser stays.
    // The redacting logger from the start: with bufferLogs, an error during DI would go to
    // Nest's plain console logger before the swap ever happened.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class; a literal is how it is meant to be called.
    { logger: new PinoNestLogger(logger), abortOnError: false, bodyParser: false },
  );
  try {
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

    await app.init();
    await fastify.ready();

    checkRoutePolicy(app);
    checkRequestValidation(app);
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
