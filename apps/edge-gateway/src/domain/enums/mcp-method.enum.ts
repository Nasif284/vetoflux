/** The only methods the gateway serves. */
export const McpMethods = Object.freeze({
  INITIALIZE: "initialize",
  INITIALIZED: "notifications/initialized",
  CANCELLED: "notifications/cancelled",
  PING: "ping",
  TOOLS_LIST: "tools/list",
  TOOLS_CALL: "tools/call",
} as const);

export type McpMethod = (typeof McpMethods)[keyof typeof McpMethods];

export const MCP_METHOD_VALUES: readonly McpMethod[] = Object.freeze(Object.values(McpMethods));
