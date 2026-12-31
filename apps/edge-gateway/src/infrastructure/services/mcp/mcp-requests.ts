import type { IMcpSession } from "../../../application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  IUpstreamCall,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { McpMethods } from "../../../domain/enums/mcp-method.enum.ts";
import type { JsonObject } from "./mcp-messages.ts";
import { newGatewayRequestId, newProgressToken, upstreamIdOf } from "./upstream-ids.ts";

const CLIENT_INFO = { name: "vetoflux-gateway", version: "1" };

export interface IOutgoingRequest {
  readonly id: string;
  readonly method: string;
  readonly params: JsonObject;
  readonly progress?: { readonly token: string | null; readonly listener: ICallListener };
}

export function initializeRequest(protocolVersion: string): IOutgoingRequest {
  return {
    id: newGatewayRequestId(),
    method: McpMethods.INITIALIZE,
    params: { protocolVersion, capabilities: {}, clientInfo: CLIENT_INFO },
  };
}

export function toolsListRequest(cursor: string | null): IOutgoingRequest {
  return {
    id: newGatewayRequestId(),
    method: McpMethods.TOOLS_LIST,
    params: cursor === null ? {} : { cursor },
  };
}

export function toolsCallRequest(
  session: IMcpSession,
  { requestId, name, arguments: toolArguments, progressToken }: IUpstreamCall,
  listener: ICallListener,
): IOutgoingRequest {
  const upstreamToken = progressToken === null ? null : newProgressToken();
  return {
    id: upstreamIdOf(session, requestId),
    method: McpMethods.TOOLS_CALL,
    params: {
      name,
      ...(toolArguments === null ? {} : { arguments: toolArguments }),
      ...(upstreamToken === null ? {} : { _meta: { progressToken: upstreamToken } }),
    },
    progress: { token: upstreamToken, listener },
  };
}
