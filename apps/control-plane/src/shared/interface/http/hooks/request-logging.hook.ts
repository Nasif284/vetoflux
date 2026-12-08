import type { Logger } from "@vetoflux/logger";
import { requestLoggerOf } from "./request-context.hook.ts";

interface LoggedRequest {
  id: string;
  method: string;
  routeOptions: { url?: string | undefined };
}
interface LoggedReply {
  statusCode: number;
  elapsedTime: number;
}

/**
 * onResponse hook: one line per request, replacing Fastify's own request log.
 * Security: it logs the route pattern, never the URL, query, headers or body, which can hold
 * tokens (an OAuth `code`), cookies or passwords.
 */
export function createRequestLoggingHook(
  logger: Logger,
): (request: LoggedRequest, reply: LoggedReply) => Promise<void> {
  return (request, reply) => {
    const requestLogger = requestLoggerOf(request) ?? logger.child({ request_id: request.id });
    requestLogger.info(
      {
        method: request.method,
        route: request.routeOptions.url ?? null,
        status: reply.statusCode,
        duration_ms: reply.elapsedTime,
      },
      "request completed",
    );
    return Promise.resolve();
  };
}
