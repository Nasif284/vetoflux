import type { McpRequestId } from "../../../application/ports/services/upstream-mcp.port.ts";
import { McpMethods, type McpMethod } from "../../../domain/enums/mcp-method.enum.ts";

/** Any JSON-RPC 2.0 message an agent may send; `params` is checked per method. */
export interface IMcpMessage {
  readonly jsonrpc: "2.0";
  /** Absent for a notification. */
  readonly id?: McpRequestId;
  readonly method: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface IInitializeParams {
  readonly protocolVersion: string;
}

export interface IToolsListParams {
  readonly cursor?: string;
}

export interface IToolsCallParams {
  readonly name: string;
  readonly arguments?: Readonly<Record<string, unknown>>;
  readonly _meta?: { readonly progressToken?: McpRequestId };
}

export interface ICancelledParams {
  readonly requestId: McpRequestId;
}

const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength }) as const;

const requestIdSchema = {
  anyOf: [
    text(256),
    // A larger number would lose digits, and the answer would carry another id.
    { type: "integer", minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER },
  ],
} as const;

export const mcpMessageSchema = {
  type: "object",
  required: ["jsonrpc", "method"],
  properties: {
    jsonrpc: { type: "string", const: "2.0" },
    id: requestIdSchema,
    method: { type: "string" },
    params: { type: "object" },
  },
} as const;

const anyObjectSchema = { type: "object" } as const;

export const MCP_PARAMS_SCHEMAS = {
  [McpMethods.INITIALIZE]: {
    type: "object",
    required: ["protocolVersion"],
    properties: { protocolVersion: text(64) },
  },
  [McpMethods.INITIALIZED]: anyObjectSchema,
  [McpMethods.CANCELLED]: {
    type: "object",
    required: ["requestId"],
    properties: { requestId: requestIdSchema },
  },
  [McpMethods.PING]: anyObjectSchema,
  [McpMethods.TOOLS_LIST]: { type: "object", properties: { cursor: text(1024) } },
  [McpMethods.TOOLS_CALL]: {
    type: "object",
    required: ["name"],
    properties: {
      name: text(128),
      arguments: { type: "object" },
      _meta: { type: "object", properties: { progressToken: requestIdSchema } },
    },
  },
} as const satisfies Readonly<Record<McpMethod, object>>;
