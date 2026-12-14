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

/** One log line per request. Security: the route pattern only, never URL, headers or body. */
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
