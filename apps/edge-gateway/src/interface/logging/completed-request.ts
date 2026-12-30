import { ErrorCodes } from "@vetoflux/errors";
import type { Logger } from "@vetoflux/logger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { failureFields } from "./failure-fields.ts";
import { HttpStatus } from "../http/http-status.ts";
import type { IRequestTrace } from "../http/request-trace.ts";

// Security: fields are listed one by one; the raw path, headers and body never reach the log.
export function logCompletedRequest(
  logger: Logger,
  request: FastifyRequest,
  reply: FastifyReply,
  { startedAt, outcome, failure, access, mcpMethod, toolId }: IRequestTrace,
): void {
  const isUnavailable =
    reply.statusCode >= HttpStatus.SERVICE_UNAVAILABLE ||
    outcome === ErrorCodes.GATEWAY_UNAVAILABLE;
  // An MCP failure is answered with 200, so the status alone does not show it.
  const isMcpFailure = failure !== null && reply.statusCode <= HttpStatus.ACCEPTED;
  const line = {
    request_id: request.id,
    method: request.method,
    route: request.routeOptions.url ?? null,
    status: reply.statusCode,
    // Fastify measures elapsedTime only with its own logger or an onResponse hook.
    duration_ms: Math.round(performance.now() - startedAt),
    outcome,
    ...(access === null
      ? {}
      : {
          workspace_id: access.config.workspaceId.value,
          agent_id: access.agent.id,
          upstream_id: access.upstream.id,
          mcp_method: mcpMethod,
        }),
    ...(toolId === null ? {} : { tool_id: toolId }),
    ...((isUnavailable || isMcpFailure) && failure !== null ? failureFields(failure) : {}),
  };
  if (isUnavailable) {
    logger.warn(line, "request completed");
  } else {
    logger.info(line, "request completed");
  }
}
