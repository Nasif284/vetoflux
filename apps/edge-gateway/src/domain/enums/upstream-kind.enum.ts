export const UpstreamKinds = Object.freeze({
  MCP_REMOTE: "mcp_remote",
  MCP_LOCAL: "mcp_local",
  LLM_PROVIDER: "llm_provider",
} as const);

export type UpstreamKind = (typeof UpstreamKinds)[keyof typeof UpstreamKinds];

export const UPSTREAM_KIND_VALUES: readonly UpstreamKind[] = Object.freeze(
  Object.values(UpstreamKinds),
);
