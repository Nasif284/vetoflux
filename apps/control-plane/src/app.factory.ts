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

/** Builds the S4 app without listening; rejects on broken route rules or an RLS-bypassing login. */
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
    // Security: trust X-Forwarded-* only from TRUSTED_PROXY_CIDRS; a hop count trusts any peer.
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

  // abortOnError false (DI errors throw); no bodyParser (CORS simple forms); logger before DI.
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(config, logger, overrides),
    adapter,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class; a literal is how it is meant to be called.
    { logger: new PinoNestLogger(logger), abortOnError: false, bodyParser: false },
  );
  try {
    const fastify = app.getHttpAdapter().getInstance();
    // Order matters (spec §4.5): request ID, then security headers, then CORS before the guards.
    fastify.addHook("onRequest", createRequestContextHook(logger));
    fastify.addHook("onRequest", securityHeadersHook);
    await app.register(fastifyCors, {
      // A list, not a string: the plugin then echoes only a matching Origin, never every caller's.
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
    // Security: no text/plain parser, so any non-JSON body is refused before a handler sees it.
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

// F10: an unreachable database does not stop startup; a login that bypasses RLS does.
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
