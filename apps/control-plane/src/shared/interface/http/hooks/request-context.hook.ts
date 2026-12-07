import type { Logger } from "@vetoflux/logger";

// The parts of Fastify's request and reply these hooks use, so they do not need Fastify's types.
interface ContextRequest {
  id: string;
  requestLogger?: Logger;
}
interface HeaderReply {
  header(name: string, value: string): unknown;
}

/**
 * onRequest hook, registered first: binds a child logger to the request ID and returns the ID
 * in `x-request-id`, so every later log line and error can be matched to this request.
 */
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
