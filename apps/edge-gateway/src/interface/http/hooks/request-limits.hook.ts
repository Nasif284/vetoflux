import type { FastifyReply, FastifyRequest } from "fastify";
import type { IRequestLimits } from "../../../application/ports/services/request-limits.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { onRequestEnd } from "../request-end.ts";
import { traceOf } from "../request-trace.ts";

/** Runs after the access check, because the limits belong to an agent. */
export function createRequestLimitsHook(
  limits: IRequestLimits,
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return (request, reply) => {
    const trace = traceOf(request);
    const { access } = trace;
    if (access === null) {
      return refuse("The access check did not run");
    }
    const owner = { workspaceId: access.config.workspaceId.value, agentId: access.agent.id };
    const closeRequest = limits.openRequest(owner);
    if (closeRequest === null) {
      return refuse("Too many requests are open");
    }
    onRequestEnd(reply, closeRequest);
    trace.takeBodyBytes = (bytes) => {
      const giveBack = limits.receiveBody(owner, bytes);
      if (giveBack === null) {
        return false;
      }
      // Security: held until the end, because the parsed body stays in memory that long.
      onRequestEnd(reply, giveBack);
      return true;
    };
    return Promise.resolve();
  };
}

function refuse(reason: string): Promise<never> {
  return Promise.reject(EdgeGatewayErrors.gatewayUnavailable(new Error(reason)));
}
