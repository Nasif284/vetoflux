import type { IToolSummary } from "../../tools/index.ts";
import { KIND_LABELS, UpstreamKinds, type IUpstreamSummary } from "../../upstreams/index.ts";
import { ToolScopes } from "../constants/grant-limits.ts";
import type { IAgentGrant } from "../interfaces/agents.interfaces.ts";
import type { SetGrantFormValues } from "../validators/set-grant.schema.ts";

export function toGrantFormValues(
  upstream: IUpstreamSummary | null,
  grant?: IAgentGrant,
): SetGrantFormValues {
  const names = grant?.allowedToolNames ?? [];
  return {
    kind: upstream?.kind ?? UpstreamKinds.MCP_REMOTE,
    toolScope: grant?.toolScope ?? ToolScopes.LISTED,
    tickedNames: [...names],
    typedNames: names.join("\n"),
    maxOutputTokens: grant?.maxOutputTokens?.toString() ?? "",
  };
}

function toolCountText(count: number): string {
  if (count === 0) {
    return "no tools yet";
  }
  return count === 1 ? "1 tool" : `${String(count)} tools`;
}

/** `"support-bot · MCP server · 9 tools"`; the number is left out until every tool is loaded. */
export function grantSubtitle(
  agentName: string,
  upstream: IUpstreamSummary | null,
  tools: readonly IToolSummary[] | undefined,
): string {
  if (upstream === null) {
    return agentName;
  }
  if (upstream.kind === UpstreamKinds.LLM_PROVIDER) {
    return `${agentName} · model provider`;
  }
  const kindText = `${agentName} · ${KIND_LABELS[upstream.kind]}`;
  return tools === undefined ? kindText : `${kindText} · ${toolCountText(tools.length)}`;
}
