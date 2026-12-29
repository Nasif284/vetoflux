import type { Logger } from "@vetoflux/logger";

interface IContextRequest {
  id: string;
  requestLogger?: Logger;
}
interface IHeaderReply {
  header(name: string, value: string): unknown;
}

export function createRequestContextHook(
  logger: Logger,
): (request: IContextRequest, reply: IHeaderReply) => Promise<void> {
  return (request, reply) => {
    request.requestLogger = logger.child({ request_id: request.id });
    reply.header("x-request-id", request.id);
    return Promise.resolve();
  };
}

export function requestLoggerOf(request: unknown): Logger | undefined {
  if (typeof request !== "object" || request === null || !("requestLogger" in request)) {
    return undefined;
  }
  const { requestLogger } = request as IContextRequest;
  return requestLogger;
}
