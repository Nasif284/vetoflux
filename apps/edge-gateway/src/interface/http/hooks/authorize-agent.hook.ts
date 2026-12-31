import type { FastifyRequest } from "fastify";
import type {
  IAuthorizeAgent,
  IAuthorizedAgent,
} from "../../../application/ports/use-cases/authorize-agent.use-case.port.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { bearerTokenOf } from "../bearer-token.ts";
import { traceOf } from "../request-trace.ts";

interface IUpstreamParams {
  readonly upstream: string;
}

/** Before the body, so nobody unknown makes the gateway buffer one; after it, for revoked keys. */
export function createAuthorizeAgentHook(
  authorizeAgent: IAuthorizeAgent,
): (request: FastifyRequest) => Promise<void> {
  return async (request) => {
    traceOf(request).access = await authorizeRequest(authorizeAgent, request);
  };
}

export function authorizeRequest(
  authorizeAgent: IAuthorizeAgent,
  request: FastifyRequest,
): Promise<IAuthorizedAgent> {
  const { upstream } = request.params as IUpstreamParams;
  return authorizeAgent.execute({
    presentedKey: bearerTokenOf(request.headers.authorization),
    upstreamName: upstream,
  });
}

export function refuseBrowsers(request: FastifyRequest): Promise<void> {
  return request.headers.origin === undefined
    ? Promise.resolve()
    : Promise.reject(EdgeGatewayErrors.browserRequestRefused());
}
