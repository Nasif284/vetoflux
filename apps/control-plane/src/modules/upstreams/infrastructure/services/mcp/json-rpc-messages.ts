import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamRequestError } from "../http/upstream-request-error.ts";
import { parseStrictJson } from "./strict-json.ts";

const JSON_RPC_VERSION = "2.0";
const METHOD_NOT_FOUND = -32601;

export type JsonObject = Record<string, unknown>;
type JsonRpcId = string | number;

export type OutgoingMessage = JsonObject & { jsonrpc: typeof JSON_RPC_VERSION };

export type IncomingMessage =
  | { kind: "result"; id: JsonRpcId; result: JsonObject }
  | { kind: "request"; id: JsonRpcId }
  | { kind: "notification" };

export function requestMessage(id: number, method: string, params: JsonObject): OutgoingMessage {
  return { jsonrpc: JSON_RPC_VERSION, id, method, params };
}

export function notificationMessage(method: string): OutgoingMessage {
  return { jsonrpc: JSON_RPC_VERSION, method };
}

export function methodNotFoundMessage(id: JsonRpcId): OutgoingMessage {
  const error = { code: METHOD_NOT_FOUND, message: "Method not found" };
  return { jsonrpc: JSON_RPC_VERSION, id, error };
}

/** The messages in one body or event; protocol 2025-03-26 may send several as an array. */
export function parseMessages(text: string): IncomingMessage[] {
  const value = parseStrictJson(text);
  return Array.isArray(value) ? value.map(parseMessage) : [parseMessage(value)];
}

/** Also refuses a JSON-RPC `error` answer, whose text is never kept. */
function parseMessage(value: unknown): IncomingMessage {
  if (!isJsonObject(value) || value["jsonrpc"] !== JSON_RPC_VERSION) {
    throw invalidResponse();
  }
  const { id, method, result } = value;
  if (typeof method === "string" && id === undefined) {
    return { kind: "notification" };
  }
  if (typeof id !== "string" && typeof id !== "number") {
    throw invalidResponse();
  }
  if (typeof method === "string") {
    return { kind: "request", id };
  }
  if (value["error"] !== undefined || !isJsonObject(result)) {
    throw invalidResponse();
  }
  return { kind: "result", id, result };
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function invalidResponse(): UpstreamRequestError {
  return new UpstreamRequestError(UpstreamSyncFailures.INVALID_RESPONSE);
}
