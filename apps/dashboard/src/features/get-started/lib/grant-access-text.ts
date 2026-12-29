import { type IAgentGrant, ToolScopes } from "../../agents/index.ts";
import { type UpstreamKind, UpstreamKinds } from "../../upstreams/index.ts";

export function grantAccessText(grant: IAgentGrant | undefined, kind: UpstreamKind): string {
  if (grant === undefined) {
    return "No access";
  }
  if (kind === UpstreamKinds.LLM_PROVIDER) {
    return "Every model";
  }
  if (grant.toolScope === ToolScopes.ALL) {
    return "All tools";
  }
  const count = grant.allowedToolNames.length;
  return count === 1 ? "1 tool" : `${String(count)} tools`;
}
