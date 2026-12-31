import { createHash } from "node:crypto";
import type { IAuthorizedAgent } from "../../src/application/ports/use-cases/authorize-agent.use-case.port.ts";
import { Agent } from "../../src/domain/entities/agent.entity.ts";
import { Upstream, type IToolLabels } from "../../src/domain/entities/upstream.entity.ts";
import {
  WorkspaceConfig,
  type IPolicyBundle,
} from "../../src/domain/entities/workspace-config.entity.ts";
import { AgentStatuses } from "../../src/domain/enums/agent-status.enum.ts";
import { AuthTypes } from "../../src/domain/enums/auth-type.enum.ts";
import { CredentialStates } from "../../src/domain/enums/credential-state.enum.ts";
import { KeyModes } from "../../src/domain/enums/key-mode.enum.ts";
import { ToolScopes } from "../../src/domain/enums/tool-scope.enum.ts";
import { ToolStatuses } from "../../src/domain/enums/tool-status.enum.ts";
import { UpstreamKinds } from "../../src/domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../src/domain/enums/upstream-status.enum.ts";
import { UpstreamTransports } from "../../src/domain/enums/upstream-transport.enum.ts";
import { WorkspaceStatuses } from "../../src/domain/enums/workspace-status.enum.ts";
import { ConfigVersion } from "../../src/domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../src/domain/value-objects/workspace-id.value-object.ts";

export type AgentProps = Parameters<typeof Agent.create>[0];
export type AgentKeyProps = AgentProps["keys"][number];
export type GrantProps = AgentProps["grants"][number];
export type UpstreamProps = Parameters<typeof Upstream.create>[0];
export type ToolProps = UpstreamProps["tools"][number];
export type WorkspaceConfigProps = Parameters<typeof WorkspaceConfig.create>[0];

export const WORKSPACE_ID = "11111111-1111-4111-8111-111111111111";
export const AGENT_ID = "22222222-2222-4222-8222-222222222222";
export const OTHER_AGENT_ID = "22222222-2222-4222-8222-333333333333";
export const UPSTREAM_ID = "44444444-4444-4444-8444-444444444444";
export const OTHER_UPSTREAM_ID = "44444444-4444-4444-8444-555555555555";

export function fakeHash(fill: number, length = 32): Uint8Array {
  return new Uint8Array(length).fill(fill);
}

export function anAgentKey(overrides: Partial<AgentKeyProps> = {}): AgentKeyProps {
  return { hash: fakeHash(1), mode: KeyModes.LIVE, expiresAt: null, ...overrides };
}

export function aGrant(overrides: Partial<GrantProps> = {}): GrantProps {
  return { upstreamId: UPSTREAM_ID, toolScope: ToolScopes.ALL, allowedToolNames: [], ...overrides };
}

export function anAgentProps(overrides: Partial<AgentProps> = {}): AgentProps {
  return {
    id: AGENT_ID,
    name: "support-bot",
    environment: "production",
    status: AgentStatuses.ACTIVE,
    keys: [anAgentKey()],
    grants: [aGrant()],
    ...overrides,
  };
}

export function anAgent(overrides: Partial<AgentProps> = {}): Agent {
  return Agent.create(anAgentProps(overrides));
}

export function aToolLabels(overrides: Partial<IToolLabels> = {}): IToolLabels {
  return {
    readsPrivate: false,
    readsUntrusted: false,
    sendsExternal: false,
    writesData: false,
    canReceivePii: false,
    ...overrides,
  };
}

export function aPolicyBundle(content: string | Uint8Array = "policy bytes"): IPolicyBundle {
  const bytes = Uint8Array.from(Buffer.from(content));
  return { hash: Uint8Array.from(createHash("sha256").update(bytes).digest()), bytes };
}

export function aTool(overrides: Partial<ToolProps> = {}): ToolProps {
  return {
    id: "66666666-6666-4666-8666-666666666666",
    name: "search_issues",
    status: ToolStatuses.ACTIVE,
    approved: { descriptionHash: fakeHash(2), schemaHash: fakeHash(3) },
    labels: aToolLabels(),
    ...overrides,
  };
}

export function aSealedCredential(): NonNullable<UpstreamProps["credential"]> {
  return {
    ciphertext: fakeHash(4, 48),
    nonce: fakeHash(5, 12),
    wrappedDek: fakeHash(6, 60),
    kekId: "test-kek",
  };
}

export function anUpstreamProps(overrides: Partial<UpstreamProps> = {}): UpstreamProps {
  return {
    id: UPSTREAM_ID,
    name: "github",
    kind: UpstreamKinds.MCP_REMOTE,
    baseUrl: "https://mcp.example.test/mcp",
    transport: UpstreamTransports.STREAMABLE_HTTP,
    authType: AuthTypes.BEARER,
    authHeaderName: null,
    status: UpstreamStatuses.ACTIVE,
    credentialState: CredentialStates.SEALED,
    credential: aSealedCredential(),
    credentialVersion: 1,
    tools: [aTool()],
    ...overrides,
  };
}

export function anUpstream(overrides: Partial<UpstreamProps> = {}): Upstream {
  return Upstream.create(anUpstreamProps(overrides));
}

export function anLlmProvider(overrides: Partial<UpstreamProps> = {}): Upstream {
  return anUpstream({
    kind: UpstreamKinds.LLM_PROVIDER,
    baseUrl: "https://llm.example.test",
    transport: null,
    tools: [],
    ...overrides,
  });
}

export function aLocalUpstream(overrides: Partial<UpstreamProps> = {}): Upstream {
  return anUpstream({
    kind: UpstreamKinds.MCP_LOCAL,
    baseUrl: null,
    transport: UpstreamTransports.STDIO,
    authType: AuthTypes.NONE,
    credentialState: CredentialStates.NONE,
    credential: null,
    credentialVersion: 0,
    ...overrides,
  });
}

export function aWorkspaceConfigProps(
  overrides: Partial<WorkspaceConfigProps> = {},
): WorkspaceConfigProps {
  return {
    workspaceId: WorkspaceId.create(WORKSPACE_ID),
    version: ConfigVersion.create(7n),
    status: WorkspaceStatuses.ACTIVE,
    policyVersionId: null,
    policyBundle: null,
    agents: [anAgent()],
    upstreams: [anUpstream()],
    ...overrides,
  };
}

export function aWorkspaceConfig(overrides: Partial<WorkspaceConfigProps> = {}): WorkspaceConfig {
  return WorkspaceConfig.create(aWorkspaceConfigProps(overrides));
}

export function anAccess(
  options: {
    upstream?: Partial<UpstreamProps>;
    grant?: Partial<GrantProps>;
    policyVersionId?: string | null;
    agent?: Partial<AgentProps>;
    policyBundle?: IPolicyBundle | null;
    configVersion?: bigint;
  } = {},
): IAuthorizedAgent {
  const upstream = anUpstream(options.upstream);
  const grant = aGrant(options.grant);
  const agent = anAgent({ grants: [grant], ...options.agent });
  const config = aWorkspaceConfig({
    agents: [agent],
    upstreams: [upstream],
    policyVersionId: options.policyVersionId === undefined ? "policy-1" : options.policyVersionId,
    policyBundle: options.policyBundle === undefined ? aPolicyBundle() : options.policyBundle,
    ...(options.configVersion === undefined
      ? {}
      : { version: ConfigVersion.create(options.configVersion) }),
  });
  return { agent, grant, upstream, config };
}
