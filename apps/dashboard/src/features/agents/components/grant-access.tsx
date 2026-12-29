import { type UpstreamKind, UpstreamKinds } from "../../upstreams/index.ts";
import { ToolScopes } from "../constants/grant-limits.ts";
import type { IAgentGrant } from "../interfaces/agents.interfaces.ts";

export interface IGrantAccessProps {
  readonly grant: IAgentGrant;
  /** Undefined while the upstreams are not loaded. */
  readonly kind: UpstreamKind | undefined;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

function accessText({ maxOutputTokens }: IAgentGrant, kind: UpstreamKind | undefined) {
  if (kind === UpstreamKinds.LLM_PROVIDER || maxOutputTokens !== null) {
    return {
      title: "Every model of this provider",
      detail:
        maxOutputTokens === null
          ? "No cap on output tokens"
          : `Up to ${NUMBER_FORMATTER.format(maxOutputTokens)} output tokens`,
    };
  }
  return kind === undefined
    ? { title: "All tools or models", detail: "Including those added later" }
    : { title: "All tools", detail: "Including tools added later" };
}

export function GrantAccess({ grant, kind }: IGrantAccessProps) {
  if (grant.toolScope === ToolScopes.LISTED) {
    const count = grant.allowedToolNames.length;
    return (
      <div className="flex flex-col gap-4">
        <span className="text-body text-text-primary">
          {count === 1 ? "1 tool" : `${String(count)} tools`}
        </span>
        <span className="font-mono text-mono-small wrap-anywhere text-text-secondary">
          {grant.allowedToolNames.join(", ")}
        </span>
      </div>
    );
  }
  const { title, detail } = accessText(grant, kind);
  return (
    <div className="flex flex-col gap-4">
      <span className="text-body text-text-primary">{title}</span>
      <span className="text-small text-text-secondary">{detail}</span>
    </div>
  );
}
