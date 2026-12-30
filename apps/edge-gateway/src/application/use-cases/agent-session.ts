import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import type {
  IMcpSession,
  ISessionOwner,
  ISessionToken,
} from "../ports/services/session-token.port.ts";
import type { IAuthorizedAgent } from "../ports/use-cases/authorize-agent.use-case.port.ts";

/** The agent, upstream and base URL a session token is bound to. */
export function sessionOwnerOf({ config, agent, upstream }: IAuthorizedAgent): ISessionOwner {
  return {
    workspaceId: config.workspaceId.value,
    agentId: agent.id,
    upstreamId: upstream.id,
    baseUrl: baseUrlOf(upstream),
  };
}

/** Throws VALIDATION_FAILED without a token, and NOT_FOUND for one that does not open. */
export function openSession(
  sessionToken: ISessionToken,
  access: IAuthorizedAgent,
  token: string | null,
): IMcpSession {
  if (token === null) {
    throw EdgeGatewayErrors.requestInvalid();
  }
  const session = sessionToken.open(token, sessionOwnerOf(access));
  if (session === null) {
    throw EdgeGatewayErrors.sessionNotFound();
  }
  return session;
}

function baseUrlOf({ baseUrl }: IAuthorizedAgent["upstream"]): string {
  if (baseUrl === null) {
    throw EdgeGatewayErrors.configInvalid("a granted MCP upstream has no base URL");
  }
  return baseUrl;
}
