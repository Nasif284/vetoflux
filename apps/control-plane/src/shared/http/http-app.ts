import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { Logger } from "@vetoflux/logger";
import { LogController, type FastifyReply, type FastifyRequest } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { toErrorResponse } from "./http-error.ts";

/** Larger bodies are refused with 413 before any code reads them (spec §4.9, §9). */
export const BODY_LIMIT_BYTES = 16 * 1024;

/** Every S4 route lives under this prefix. */
export const API_PREFIX = "api/v1";

export interface FastifyAdapterOptions {
  /** Request logging goes here. Without it Fastify logs nothing (tests). */
  readonly logger?: Logger;
  /**
   * Proxy addresses and CIDR ranges to believe (spec Q22). X-Forwarded-For is used only when
   * the connection comes from one of them, and `request.ip` is then the nearest address that
   * is not a listed proxy, so a client cannot plant its own. Empty (the default) ignores the
   * header: a direct client can never fake its address.
   */
  readonly trustedProxies?: readonly string[];
}

export function createFastifyAdapter(options: FastifyAdapterOptions = {}): FastifyAdapter {
  const proxies = options.trustedProxies ?? [];
  return new FastifyAdapter({
    bodyLimit: BODY_LIMIT_BYTES,
    // S4 makes its own request IDs. A client-sent X-Request-Id is never trusted, so nobody can
    // plant a misleading ID in our logs.
    requestIdHeader: false,
    genReqId: () => uuidv7(),
    // Request log lines carry `request_id`, the same name as in the api.md error body.
    logController: new LogController({ requestIdLogLabel: "request_id" }),
    trustProxy: proxies.length > 0 ? [...proxies] : false,
    ...(options.logger === undefined
      ? {}
      : { loggerInstance: options.logger.child({}, { serializers: REQUEST_LOG_SERIALIZERS }) }),
  });
}

/**
 * What Fastify's "incoming request" and "request completed" lines may contain. Its defaults
 * log the full URL (with the query string, where a verify token or an OAuth code can be), the
 * host and the client address. These keep only the method, the route pattern
 * (`/api/v1/auth/email/verify`, never the real path, which can carry IDs or tokens) and the
 * status. No headers, so no cookie or Authorization header can reach the log.
 */
const REQUEST_LOG_SERIALIZERS = {
  req: (request: FastifyRequest) => ({
    method: request.method,
    // Undefined when no route matched (a 404): then nothing about the path is logged.
    route: request.routeOptions.url ?? null,
  }),
  res: (reply: FastifyReply) => ({ statusCode: reply.statusCode }),
};

/**
 * HTTP settings shared by the real app and the tests, so tests run exactly what production
 * runs. Call before `app.init()`.
 */
export async function configureHttpApp(
  app: NestFastifyApplication,
  options: {
    logger: Logger;
    /** The dashboard's origin, the only one CORS allows. Without it, no origin is allowed. */
    dashboardOrigin?: string;
  },
): Promise<void> {
  app.setGlobalPrefix(API_PREFIX);
  await app.register(fastifyCookie);
  await app.register(fastifyCors, {
    // A function, not a string: with a string @fastify/cors sends it back to every caller.
    // Answering false gives any other origin no CORS headers at all.
    origin: (origin, callback) => {
      callback(null, origin !== undefined && origin === options.dashboardOrigin);
    },
    // The browser may send the refresh cookie on these requests (spec Q8).
    credentials: true,
  });

  const fastify = app.getHttpAdapter().getInstance();

  // The whole API returns per-user data and session tokens: never store a response in a
  // browser or proxy cache. Set on every response, errors included.
  fastify.addHook("onSend", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    reply.header("pragma", "no-cache");
  });

  app.useGlobalFilters(new ApiExceptionFilter(options.logger));
}

/**
 * Every error in the api.md shape: those thrown in guards, pipes and controllers, and those
 * Fastify raises before a route runs (body too large, wrong content type, malformed JSON),
 * which Nest's Fastify adapter also passes to the global filters. Tests cover both kinds.
 */
@Catch()
class ApiExceptionFilter implements ExceptionFilter {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    sendError(
      error,
      http.getRequest<FastifyRequest>(),
      http.getResponse<FastifyReply>(),
      this.#logger,
    );
  }
}

function sendError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
  logger: Logger,
): void {
  const response = toErrorResponse(error, request.id, logger);
  void reply.status(response.status).send(response.body);
}
