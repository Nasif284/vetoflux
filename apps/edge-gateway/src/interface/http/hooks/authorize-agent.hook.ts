import type { FastifyRequest } from "fastify";
import type { IAuthorizeAgent } from "../../../application/ports/use-cases/authorize-agent.use-case.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { traceOf } from "../request-trace.ts";

const BEARER = /^Bearer ([^\s,]+)$/i;

interface IUpstreamParams {
  readonly upstream: string;
}

/** Runs before the body is read, so an unknown caller cannot make the gateway buffer one. */
export function createAuthorizeAgentHook(
  authorizeAgent: IAuthorizeAgent,
): (request: FastifyRequest) => Promise<void> {
  return async (request) => {
    const { upstream } = request.params as IUpstreamParams;
    traceOf(request).access = await authorizeAgent.execute({
      presentedKey: bearerToken(request.headers.authorization),
      upstreamName: upstream,
    });
  };
}

export function refuseBrowsers(request: FastifyRequest): Promise<void> {
  return request.headers.origin === undefined
    ? Promise.resolve()
    : Promise.reject(EdgeGatewayErrors.browserRequestRefused());
}

function bearerToken(header: string | undefined): string | null {
  return BEARER.exec(header ?? "")?.[1] ?? null;
}
