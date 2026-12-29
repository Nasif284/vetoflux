import type { ISegmentItem } from "../../../shared/ui/segmented.tsx";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export const UpstreamKinds = {
  MCP_REMOTE: "mcp_remote",
  MCP_LOCAL: "mcp_local",
  LLM_PROVIDER: "llm_provider",
} as const satisfies Record<string, UpstreamKind>;

export const KIND_LABELS: Record<UpstreamKind, string> = {
  mcp_remote: "MCP server",
  mcp_local: "Local MCP server",
  llm_provider: "Model provider",
};

export const KIND_DESCRIPTIONS: Record<UpstreamKind, string> = {
  mcp_remote: "Remote, over Streamable HTTP or SSE",
  mcp_local: "Runs next to your agent through the stdio wrapper.",
  llm_provider: "OpenAI, Anthropic or Gemini, with your own key. Needed for dollar budgets",
};

/** Shorter, for the flat form. */
export const FLAT_KIND_DESCRIPTIONS: Record<UpstreamKind, string> = {
  mcp_remote: "Remote, over Streamable HTTP or SSE.",
  mcp_local: "Runs next to your agent through the stdio wrapper.",
  llm_provider: "OpenAI, Anthropic or Gemini, with your own key.",
};

export const ALL_KINDS = "all";

export type KindFilter = UpstreamKind | typeof ALL_KINDS;

export const KIND_FILTER_ITEMS: readonly ISegmentItem<KindFilter>[] = [
  { id: ALL_KINDS, label: "All" },
  { id: UpstreamKinds.MCP_REMOTE, label: "Remote MCP" },
  { id: UpstreamKinds.MCP_LOCAL, label: "Local MCP" },
  { id: UpstreamKinds.LLM_PROVIDER, label: "Model providers" },
];
