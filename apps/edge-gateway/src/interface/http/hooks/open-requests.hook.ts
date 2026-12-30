import type { FastifyReply, FastifyRequest } from "fastify";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import type { RequestDrain } from "../request-drain.ts";
import { onRequestEnd } from "../request-end.ts";

/** Refuses new requests while the gateway stops, and counts the others until they end. */
export function createOpenRequestsHook(
  drain: RequestDrain,
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return (_request, reply) => {
    if (drain.isDraining) {
      const cause = new Error("the gateway is stopping");
      return Promise.reject(EdgeGatewayErrors.gatewayUnavailable(cause));
    }
    drain.enter();
    onRequestEnd(reply, () => {
      drain.leave();
    });
    return Promise.resolve();
  };
}
