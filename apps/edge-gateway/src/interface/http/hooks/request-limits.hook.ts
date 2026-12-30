import type { FastifyReply, FastifyRequest } from "fastify";
import type {
  IRequestLimits,
  IRequestOwner,
} from "../../../application/ports/services/request-limits.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { onRequestEnd } from "../request-end.ts";
import { traceOf } from "../request-trace.ts";

export interface IRequestLimitsHooks {
  /** Runs after the access check, because the limits belong to an agent. */
  readonly beforeBody: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  /** Counts a body without a declared length by its real size from here on. */
  readonly afterBody: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

interface IUndeclaredBody {
  readonly owner: IRequestOwner;
  readonly giveBodyBack: () => void;
}

export function createRequestLimitsHooks(
  limits: IRequestLimits,
  maxBodyBytes: number,
): IRequestLimitsHooks {
  const undeclaredBodies = new WeakMap<FastifyRequest, IUndeclaredBody>();
  return {
    beforeBody(request, reply) {
      const { access } = traceOf(request);
      if (access === null) {
        return refuse("The access check did not run");
      }
      const owner = { workspaceId: access.config.workspaceId.value, agentId: access.agent.id };
      const closeRequest = limits.openRequest(owner);
      if (closeRequest === null) {
        return refuse("Too many requests are open");
      }
      onRequestEnd(reply, closeRequest);
      const giveBodyBack = limits.receiveBody(owner, bodyBytesOf(request, maxBodyBytes));
      if (giveBodyBack === null) {
        return refuse("Too many body bytes are held");
      }
      // Security: held until the end, because the parsed body stays in memory that long.
      onRequestEnd(reply, giveBodyBack);
      if (request.headers["content-length"] === undefined) {
        undeclaredBodies.set(request, { owner, giveBodyBack });
      }
      return Promise.resolve();
    },
    afterBody(request, reply) {
      const undeclared = undeclaredBodies.get(request);
      const { bodyBytes } = traceOf(request);
      if (undeclared === undefined || bodyBytes === null) {
        return Promise.resolve();
      }
      undeclared.giveBodyBack();
      const giveRealSizeBack = limits.receiveBody(undeclared.owner, bodyBytes);
      if (giveRealSizeBack === null) {
        return refuse("Too many body bytes are held");
      }
      onRequestEnd(reply, giveRealSizeBack);
      return Promise.resolve();
    },
  };
}

function refuse(reason: string): Promise<never> {
  return Promise.reject(EdgeGatewayErrors.gatewayUnavailable(new Error(reason)));
}

// Security: without a declared length the body counts in full, so leaving it out gains nothing.
function bodyBytesOf({ headers }: FastifyRequest, maxBodyBytes: number): number {
  const declared = Number(headers["content-length"] ?? maxBodyBytes);
  return Number.isSafeInteger(declared) ? Math.min(declared, maxBodyBytes) : maxBodyBytes;
}
