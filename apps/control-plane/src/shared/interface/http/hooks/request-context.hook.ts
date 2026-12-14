import type { Logger } from "@vetoflux/logger";

// The parts of Fastify's request and reply these hooks use, so they do not need Fastify's types.
interface ContextRequest {
  id: string;
  requestLogger?: Logger;
}
interface HeaderReply {
  header(name: string, value: string): unknown;
}

/** First onRequest hook: binds a logger to the request ID and returns it in `x-request-id`. */
export function createRequestContextHook(
  logger: Logger,
): (request: ContextRequest, reply: HeaderReply) => Promise<void> {
  return (request, reply) => {
    request.requestLogger = logger.child({ request_id: request.id });
    reply.header("x-request-id", request.id);
    return Promise.resolve();
  };
}

/** The request's child logger (every line carries its request_id), or undefined before the hook ran. */
export function requestLoggerOf(request: unknown): Logger | undefined {
  if (typeof request !== "object" || request === null || !("requestLogger" in request)) {
    return undefined;
  }
  const { requestLogger } = request as ContextRequest;
  return requestLogger;
}
