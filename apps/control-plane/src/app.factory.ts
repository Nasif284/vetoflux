import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { createLogger } from "@vetoflux/logger";
import type { IAppOverrides } from "./app-overrides.ts";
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

export type { IAppOverrides } from "./app-overrides.ts";

type FrameworkErrors = NonNullable<
  Extract<
    ConstructorParameters<typeof FastifyAdapter>[0],
    { frameworkErrors?: unknown }
  >["frameworkErrors"]
>;

export async function createApp(
  config: ControlPlaneConfig,
  overrides: IAppOverrides = {},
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
    trustProxy: proxies.length > 0 ? proxies : false,
    frameworkErrors: handleFrameworkError,
    genReqId: () => newUuidV7(),
    requestIdHeader: false,
    logger: false,
    onProtoPoisoning: "error",
    onConstructorPoisoning: "error",
    return503OnClosing: true,
    requestTimeout: config.REQUEST_TIMEOUT_MS,
    connectionTimeout: config.REQUEST_TIMEOUT_MS,
    keepAliveTimeout: config.KEEP_ALIVE_TIMEOUT_MS,
    forceCloseConnections: "idle",
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(config, logger, overrides),
    adapter,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class; a literal is how it is meant to be called.
    { logger: new PinoNestLogger(logger), abortOnError: false, bodyParser: false },
  );
  try {
    const fastify = app.getHttpAdapter().getInstance();

    fastify.addHook("onRequest", createRequestContextHook(logger));
    fastify.addHook("onRequest", securityHeadersHook);

    await app.register(fastifyCors, {
      origin: [config.DASHBOARD_ORIGIN],
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["authorization", "content-type", "idempotency-key"],
      exposedHeaders: ["x-request-id", "retry-after"],
      maxAge: 600,
    });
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
