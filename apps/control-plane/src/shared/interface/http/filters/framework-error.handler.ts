import type { Logger } from "@vetoflux/logger";
import { SECURITY_HEADERS } from "../hooks/security-headers.hook.ts";
import { toErrorResponse } from "./error-response.mapper.ts";

interface FrameworkRequest {
  id: string;
}
interface FrameworkReply {
  header(name: string, value: string): unknown;
  code(status: number): unknown;
  send(payload?: unknown): unknown;
}

/**
 * Fastify's `frameworkErrors`: a malformed URL or an over-long path parameter fails in the
 * router, before any hook or Nest filter runs. Answers through the same mapper, with the request
 * ID and security headers the hooks would have added, and never echoes the path.
 */
export function createFrameworkErrorHandler(
  logger: Logger,
): (error: Error, request: FrameworkRequest, reply: FrameworkReply) => void {
  return (error, request, reply) => {
    const { status, body, unexpected } = toErrorResponse(error, request.id);
    if (unexpected) {
      logger.error({ request_id: request.id, err: error }, "Unexpected router error");
    } else {
      logger.info({ request_id: request.id, error_code: body.code }, "Request failed");
    }
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      reply.header(name, value);
    }
    reply.header("x-request-id", request.id);
    reply.code(status);
    reply.send(body);
  };
}
