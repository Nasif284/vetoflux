import type { Logger } from "@vetoflux/logger";
import { requestLoggerOf } from "./request-context.hook.ts";

interface ILoggedRequest {
  id: string;
  method: string;
  routeOptions: { url?: string | undefined };
}
interface ILoggedReply {
  statusCode: number;
  elapsedTime: number;
}

export function createRequestLoggingHook(
  logger: Logger,
): (request: ILoggedRequest, reply: ILoggedReply) => Promise<void> {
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
