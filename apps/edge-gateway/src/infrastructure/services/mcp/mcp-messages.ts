import { parseStrictJson, TransportFailures, UpstreamRequestError } from "@vetoflux/mcp-transport";
import type { McpRequestId } from "../../../application/ports/services/upstream-mcp.port.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";

const JSON_RPC_VERSION = "2.0";
const METHOD_NOT_FOUND = -32601;

export type JsonObject = Readonly<Record<string, unknown>>;

export type IncomingMessage =
  | { readonly kind: "result"; readonly id: McpRequestId; readonly result: JsonObject }
  | {
      readonly kind: "error";
      readonly id: McpRequestId;
      readonly code: number;
      readonly message: string;
    }
  | { readonly kind: "request"; readonly id: McpRequestId }
  | { readonly kind: "notification"; readonly method: string; readonly params: JsonObject };

export function requestMessage(id: McpRequestId, method: string, params: JsonObject): JsonObject {
  return { jsonrpc: JSON_RPC_VERSION, id, method, params };
}

export function notificationMessage(method: string, params?: JsonObject): JsonObject {
  return { jsonrpc: JSON_RPC_VERSION, method, ...(params === undefined ? {} : { params }) };
}

export function methodNotFoundMessage(id: McpRequestId): JsonObject {
  const error = { code: METHOD_NOT_FOUND, message: "Method not found" };
  return { jsonrpc: JSON_RPC_VERSION, id, error };
}

/** The messages in one body or event; protocol 2025-03-26 may send several as an array. */
export function readMessages(
  text: string,
  credential: UpstreamCredential | null,
): IncomingMessage[] {
  const value = parseStrictJson(text);
  // Security: also after parsing, because an escaped character would hide the credential in the text.
  if (credential !== null && (credential.isIn(text) || credential.isIn(value))) {
    throw invalidResponse();
  }
  return Array.isArray(value) ? value.map(readMessage) : [readMessage(value)];
}

function readMessage(value: unknown): IncomingMessage {
  if (!isJsonObject(value) || value["jsonrpc"] !== JSON_RPC_VERSION) {
    throw invalidResponse();
  }
  const { id, method, params, result, error } = value;
  if (typeof method === "string" && id === undefined) {
    return { kind: "notification", method, params: isJsonObject(params) ? params : {} };
  }
  if (typeof id !== "string" && typeof id !== "number") {
    throw invalidResponse();
  }
  if (typeof method === "string") {
    return { kind: "request", id };
  }
  if (isJsonObject(result) && error === undefined) {
    return { kind: "result", id, result };
  }
  if (isJsonObject(error) && result === undefined) {
    const { code, message } = error;
    if (typeof code === "number" && Number.isSafeInteger(code) && typeof message === "string") {
      return { kind: "error", id, code, message };
    }
  }
  throw invalidResponse();
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function invalidResponse(): UpstreamRequestError {
  return new UpstreamRequestError(TransportFailures.INVALID_RESPONSE);
}
