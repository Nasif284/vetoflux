import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { IRequestLimits } from "../../../application/ports/services/request-limits.port.ts";
import { createAuthorizeAgentHook, refuseBrowsers } from "../hooks/authorize-agent.hook.ts";
import { createOpenRequestsHook } from "../hooks/open-requests.hook.ts";
import { createRequestLimitsHooks } from "../hooks/request-limits.hook.ts";
import { HttpStatus } from "../http-status.ts";
import type { RequestDrain } from "../request-drain.ts";
import { traceOf } from "../request-trace.ts";
import { mcpMessageSchema } from "../schemas/mcp.request.ts";
import { createMcpMessageHandler, type IMcpUseCases } from "./mcp-message.handler.ts";

const MCP_PATH = "/mcp/:upstream";

export function registerMcpRoutes(
  app: FastifyInstance,
  deps: IMcpUseCases & {
    drain: RequestDrain;
    requestLimits: IRequestLimits;
    maxBodyBytes: number;
  },
): void {
  const authorize = createAuthorizeAgentHook(deps.authorizeAgent);
  const limits = createRequestLimitsHooks(deps.requestLimits, deps.maxBodyBytes);
  app.post(
    MCP_PATH,
    {
      // Security: in this order, and all of it before the body is read.
      onRequest: [createOpenRequestsHook(deps.drain), refuseBrowsers, authorize, limits.beforeBody],
      preValidation: limits.afterBody,
      // Security: again, because a client can hold its body back until its key is revoked.
      preHandler: authorize,
      schema: { body: mcpMessageSchema },
    },
    createMcpMessageHandler(deps),
  );

  app.route({
    method: ["GET", "DELETE"],
    url: MCP_PATH,
    onRequest: [refuseBrowsers, refuseMethod],
    handler: refuseMethod,
  });
}

function refuseMethod(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  traceOf(request).outcome = "method_not_allowed";
  return Promise.resolve(
    reply.status(HttpStatus.METHOD_NOT_ALLOWED).header("allow", "POST").send(),
  );
}
