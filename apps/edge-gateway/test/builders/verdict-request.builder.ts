import type { IVerdictRequest } from "../../src/application/ports/services/verdict-client.port.ts";
import {
  AGENT_ID,
  aPolicyBundle,
  aTool,
  aToolLabels,
  UPSTREAM_ID,
  WORKSPACE_ID,
} from "./workspace-config.builder.ts";

export const GATEWAY_REQUEST_ID = "99999999-9999-4999-8999-999999999999";
export const POLICY_VERSION_ID = "88888888-8888-4888-8888-888888888888";

export function aVerdictRequest(overrides: Partial<IVerdictRequest> = {}): IVerdictRequest {
  return {
    requestId: GATEWAY_REQUEST_ID,
    workspaceId: WORKSPACE_ID,
    agentId: AGENT_ID,
    agentName: "support-bot",
    agentEnvironment: "production",
    upstreamId: UPSTREAM_ID,
    upstreamName: "github",
    toolId: aTool().id,
    toolName: "search_issues",
    toolLabels: aToolLabels({ readsPrivate: true, sendsExternal: true }),
    arguments: { query: "bug", nested: { list: [1, "two", null] } },
    policyVersionId: POLICY_VERSION_ID,
    policyBundle: aPolicyBundle(),
    sessionLabel: "run-1",
    sessionFlags: { readPrivate: null, readUntrusted: null },
    ...overrides,
  };
}
