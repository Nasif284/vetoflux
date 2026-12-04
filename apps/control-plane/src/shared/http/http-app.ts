import fastifyCookie from "@fastify/cookie";
import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { Logger } from "@vetoflux/logger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { toErrorResponse } from "./http-error.ts";

/** Larger bodies are refused with 413 before any code reads them (spec §4.9, §9). */
export const BODY_LIMIT_BYTES = 16 * 1024;

/** Every S4 route lives under this prefix. */
export const API_PREFIX = "api/v1";

export function createFastifyAdapter(): FastifyAdapter {
  return new FastifyAdapter({
    bodyLimit: BODY_LIMIT_BYTES,
    // S4 makes its own request IDs. A client-sent X-Request-Id is never trusted, so nobody can
    // plant a misleading ID in our logs.
    requestIdHeader: false,
    genReqId: () => uuidv7(),
  });
}

/**
 * HTTP settings shared by the real app and the tests, so tests run exactly what production
 * runs. Call before `app.init()`.
 */
export async function configureHttpApp(
  app: NestFastifyApplication,
  options: { logger: Logger },
): Promise<void> {
  app.setGlobalPrefix(API_PREFIX);
  await app.register(fastifyCookie);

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
