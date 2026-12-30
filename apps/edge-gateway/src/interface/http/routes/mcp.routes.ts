import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { IAuthorizeAgent } from "../../../application/ports/use-cases/authorize-agent.use-case.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { createAuthorizeAgentHook, refuseBrowsers } from "../hooks/authorize-agent.hook.ts";
import { createOpenRequestsHook } from "../hooks/open-requests.hook.ts";
import { HttpStatus } from "../http-status.ts";
import type { RequestDrain } from "../request-drain.ts";
import { traceOf } from "../request-trace.ts";

const MCP_PATH = "/mcp/:upstream";

export function registerMcpRoutes(
  app: FastifyInstance,
  deps: { authorizeAgent: IAuthorizeAgent; drain: RequestDrain },
): void {
  app.post(
    MCP_PATH,
    {
      // Security: in this order, and all of it before the body is read.
      onRequest: [
        createOpenRequestsHook(deps.drain),
        refuseBrowsers,
        createAuthorizeAgentHook(deps.authorizeAgent),
      ],
    },
    () =>
      Promise.reject(
        EdgeGatewayErrors.gatewayUnavailable(new Error("MCP requests are not supported yet")),
      ),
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
