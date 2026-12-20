export const GrantableUpstreamKinds = Object.freeze({
  MCP_REMOTE: "mcp_remote",
  MCP_LOCAL: "mcp_local",
  LLM_PROVIDER: "llm_provider",
} as const);

export type GrantableUpstreamKind =
  (typeof GrantableUpstreamKinds)[keyof typeof GrantableUpstreamKinds];

export const GRANTABLE_UPSTREAM_KIND_VALUES: readonly GrantableUpstreamKind[] = Object.freeze(
  Object.values(GrantableUpstreamKinds),
);
