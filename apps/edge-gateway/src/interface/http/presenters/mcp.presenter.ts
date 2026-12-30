import { ERROR_CODES, isDomainError, VetofluxError, type DomainError } from "@vetoflux/errors";
import type {
  ICallProgress,
  McpRequestId,
  UpstreamAnswer,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import type { IListToolsResult } from "../../../application/ports/use-cases/list-tools.use-case.port.ts";
import type { ProtocolVersion } from "../../../domain/enums/protocol-version.enum.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";

const JSON_RPC_VERSION = "2.0";
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;
const SERVER_INFO = { name: "vetoflux-gateway", version: "1" };

export type JsonRpcMessage = Readonly<Record<string, unknown>>;

export function toResultMessage(id: McpRequestId, result: unknown): JsonRpcMessage {
  return { jsonrpc: JSON_RPC_VERSION, id, result };
}

// Security: the gateway's own answer, because nobody has reviewed the upstream's instructions.
export function toInitializeResult(protocolVersion: ProtocolVersion): unknown {
  return { protocolVersion, capabilities: { tools: {} }, serverInfo: SERVER_INFO };
}

export function toToolsListResult({ tools, nextCursor }: IListToolsResult): unknown {
  return { tools, ...(nextCursor === null ? {} : { nextCursor }) };
}

export function toCallMessage(id: McpRequestId, answer: UpstreamAnswer): JsonRpcMessage {
  return answer.kind === "result"
    ? toResultMessage(id, answer.result)
    : toErrorMessage(id, { code: answer.code, message: answer.message });
}

export function toProgressMessage(
  progressToken: McpRequestId,
  { progress, total }: ICallProgress,
): JsonRpcMessage {
  const params = { progressToken, progress, ...(total === null ? {} : { total }) };
  return { jsonrpc: JSON_RPC_VERSION, method: "notifications/progress", params };
}

export function toMethodNotFoundMessage(id: McpRequestId): JsonRpcMessage {
  return toErrorMessage(id, { code: METHOD_NOT_FOUND, message: "Method not found" });
}

/** True for an error that MCP answers inside a JSON-RPC message, not with an HTTP status. */
export function isMcpDecision(error: unknown): error is DomainError {
  return isDomainError(error) && ERROR_CODES[error.code].jsonRpcCode !== null;
}

/** Anything unknown becomes VF_GATEWAY_UNAVAILABLE, and no cause is ever shown. */
export function toFailureMessage(
  id: McpRequestId,
  error: unknown,
  requestId: string,
): JsonRpcMessage {
  const known = isDomainError(error) ? error : EdgeGatewayErrors.gatewayUnavailable();
  const { message, ...data } = new VetofluxError(known.code, known.message, {
    requestId,
  }).toJSON();
  return toErrorMessage(id, {
    code: ERROR_CODES[known.code].jsonRpcCode ?? INTERNAL_ERROR,
    message,
    data: { ...data, retryable: known.retryable ?? data.retryable },
  });
}

function toErrorMessage(
  id: McpRequestId,
  error: { readonly code: number; readonly message: string; readonly data?: unknown },
): JsonRpcMessage {
  return { jsonrpc: JSON_RPC_VERSION, id, error };
}
