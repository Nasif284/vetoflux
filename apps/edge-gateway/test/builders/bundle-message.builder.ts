import {
  AgentStatus,
  AuthType,
  CredentialState,
  Environment,
  FailMode,
  KeyMode,
  LlmProvider,
  ToolScope,
  ToolStatus,
  Transport,
  UpstreamKind,
  UpstreamStatus,
  WorkspaceStatus,
  type ActiveKey,
  type Agent,
  type Grant,
  type Header,
  type SealedCredential,
  type Tool,
  type Upstream,
  type WorkspaceConfig,
} from "@vetoflux/proto";
import {
  AGENT_ID,
  UPSTREAM_ID,
  WORKSPACE_ID,
  aSealedCredential,
  aTool,
  anAgentKey,
  fakeHash,
} from "./workspace-config.builder.ts";

export function aHeaderMessage(overrides: Partial<Header> = {}): Header {
  return {
    workspaceId: WORKSPACE_ID,
    configVersion: 7n,
    policyVersionId: "",
    policyBundleHash: Buffer.alloc(0),
    failModeWriteTools: FailMode.FAIL_MODE_CLOSED,
    failModeReadTools: FailMode.FAIL_MODE_OPEN,
    publishedAt: { seconds: 1_798_600_000n, nanos: 0 },
    timeZone: "Europe/Berlin",
    restoreLlmReplies: false,
    status: WorkspaceStatus.WORKSPACE_STATUS_ACTIVE,
    ...overrides,
  };
}

export function aKeyMessage(overrides: Partial<ActiveKey> = {}): ActiveKey {
  return {
    keyHash: Buffer.from(anAgentKey().hash),
    mode: KeyMode.KEY_MODE_LIVE,
    expiresAt: undefined,
    ...overrides,
  };
}

export function aGrantMessage(overrides: Partial<Grant> = {}): Grant {
  return {
    upstreamId: UPSTREAM_ID,
    toolScope: ToolScope.TOOL_SCOPE_ALL,
    allowedToolNames: [],
    allowedModels: [],
    ...overrides,
  };
}

export function anAgentMessage(overrides: Partial<Agent> = {}): Agent {
  return {
    id: AGENT_ID,
    name: "support-bot",
    environment: Environment.ENVIRONMENT_PRODUCTION,
    status: AgentStatus.AGENT_STATUS_ACTIVE,
    maxIdenticalCalls: 5,
    loopWindowSeconds: 60,
    maxCallsPerMinute: 100,
    keys: [aKeyMessage()],
    grants: [aGrantMessage()],
    ...overrides,
  };
}

export function aToolMessage(overrides: Partial<Tool> = {}): Tool {
  const { id, name } = aTool();
  return {
    id,
    name,
    status: ToolStatus.TOOL_STATUS_ACTIVE,
    canReceivePii: false,
    approvedDescriptionHash: Buffer.from(fakeHash(2)),
    approvedSchemaHash: Buffer.from(fakeHash(3)),
    ...overrides,
  };
}

export function aCredentialMessage(overrides: Partial<SealedCredential> = {}): SealedCredential {
  const { ciphertext, nonce, wrappedDek, kekId } = aSealedCredential();
  return {
    ciphertext: Buffer.from(ciphertext),
    nonce: Buffer.from(nonce),
    wrappedDek: Buffer.from(wrappedDek),
    kekId,
    ...overrides,
  };
}

export function anUpstreamMessage(overrides: Partial<Upstream> = {}): Upstream {
  return {
    id: UPSTREAM_ID,
    name: "github",
    kind: UpstreamKind.UPSTREAM_KIND_MCP_REMOTE,
    provider: LlmProvider.LLM_PROVIDER_UNSPECIFIED,
    baseUrl: "https://mcp.example.test/mcp",
    transport: Transport.TRANSPORT_STREAMABLE_HTTP,
    authType: AuthType.AUTH_TYPE_BEARER,
    authHeaderName: "",
    status: UpstreamStatus.UPSTREAM_STATUS_ACTIVE,
    credentialState: CredentialState.CREDENTIAL_STATE_SEALED,
    credential: aCredentialMessage(),
    credentialVersion: 1,
    tools: [aToolMessage()],
    ...overrides,
  };
}

export function aBundleMessage(overrides: Partial<WorkspaceConfig> = {}): WorkspaceConfig {
  return {
    header: aHeaderMessage(),
    agents: [anAgentMessage()],
    upstreams: [anUpstreamMessage()],
    policyBundle: Buffer.alloc(0),
    ...overrides,
  };
}
