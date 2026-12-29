import type { Logger } from "@vetoflux/logger";
import { SECURITY_HEADERS } from "../hooks/security-headers.hook.ts";
import { toErrorResponse } from "./error-response.mapper.ts";

interface IFrameworkRequest {
  id: string;
}
interface IFrameworkReply {
  header(name: string, value: string): unknown;
  code(status: number): unknown;
  send(payload?: unknown): unknown;
}

export function createFrameworkErrorHandler(
  logger: Logger,
): (error: Error, request: IFrameworkRequest, reply: IFrameworkReply) => void {
  return (error, request, reply) => {
    const { status, body, unexpected } = toErrorResponse(error, request.id);
    if (unexpected) {
      logger.error({ request_id: request.id, err: error }, "Unexpected router error");
    } else {
      logger.info({ request_id: request.id, error_code: body.error.code }, "Request failed");
    }
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      reply.header(name, value);
    }
    reply.header("x-request-id", request.id);
    reply.code(status);
    reply.send(body);
  };
}
