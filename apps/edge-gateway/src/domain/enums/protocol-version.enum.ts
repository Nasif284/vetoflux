/** The MCP revisions the gateway speaks, to agents and to upstreams. */
export const ProtocolVersions = Object.freeze({
  V2025_06_18: "2025-06-18",
  V2025_03_26: "2025-03-26",
} as const);

export type ProtocolVersion = (typeof ProtocolVersions)[keyof typeof ProtocolVersions];

export const PROTOCOL_VERSION_VALUES: readonly ProtocolVersion[] = Object.freeze(
  Object.values(ProtocolVersions),
);
