import {
  AgentStatus,
  AuthType,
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
} from "@vetoflux/proto";

// Stored text to contract value; the text belongs to modules this one may not import.
export const bundleValues = {
  workspaceStatus: new Map<string, WorkspaceStatus>([
    ["active", WorkspaceStatus.WORKSPACE_STATUS_ACTIVE],
    ["suspended", WorkspaceStatus.WORKSPACE_STATUS_SUSPENDED],
    ["archived", WorkspaceStatus.WORKSPACE_STATUS_ARCHIVED],
  ]),
  failMode: new Map<string, FailMode>([
    ["closed", FailMode.FAIL_MODE_CLOSED],
    ["open", FailMode.FAIL_MODE_OPEN],
  ]),
  environment: new Map<string, Environment>([
    ["production", Environment.ENVIRONMENT_PRODUCTION],
    ["staging", Environment.ENVIRONMENT_STAGING],
    ["development", Environment.ENVIRONMENT_DEVELOPMENT],
  ]),
  agentStatus: new Map<string, AgentStatus>([
    ["active", AgentStatus.AGENT_STATUS_ACTIVE],
    ["paused", AgentStatus.AGENT_STATUS_PAUSED],
  ]),
  keyMode: new Map<string, KeyMode>([
    ["live", KeyMode.KEY_MODE_LIVE],
    ["test", KeyMode.KEY_MODE_TEST],
  ]),
  toolScope: new Map<string, ToolScope>([
    ["all", ToolScope.TOOL_SCOPE_ALL],
    ["listed", ToolScope.TOOL_SCOPE_LISTED],
  ]),
  upstreamKind: new Map<string, UpstreamKind>([
    ["mcp_remote", UpstreamKind.UPSTREAM_KIND_MCP_REMOTE],
    ["mcp_local", UpstreamKind.UPSTREAM_KIND_MCP_LOCAL],
    ["llm_provider", UpstreamKind.UPSTREAM_KIND_LLM_PROVIDER],
  ]),
  llmProvider: new Map<string, LlmProvider>([
    ["openai", LlmProvider.LLM_PROVIDER_OPENAI],
    ["anthropic", LlmProvider.LLM_PROVIDER_ANTHROPIC],
    ["gemini", LlmProvider.LLM_PROVIDER_GEMINI],
  ]),
  transport: new Map<string, Transport>([
    ["streamable_http", Transport.TRANSPORT_STREAMABLE_HTTP],
    ["sse", Transport.TRANSPORT_SSE],
    ["stdio", Transport.TRANSPORT_STDIO],
  ]),
  authType: new Map<string, AuthType>([
    ["none", AuthType.AUTH_TYPE_NONE],
    ["bearer", AuthType.AUTH_TYPE_BEARER],
    ["custom_header", AuthType.AUTH_TYPE_CUSTOM_HEADER],
    ["basic", AuthType.AUTH_TYPE_BASIC],
  ]),
  upstreamStatus: new Map<string, UpstreamStatus>([
    ["active", UpstreamStatus.UPSTREAM_STATUS_ACTIVE],
    ["unreachable", UpstreamStatus.UPSTREAM_STATUS_UNREACHABLE],
    ["disabled", UpstreamStatus.UPSTREAM_STATUS_DISABLED],
  ]),
  toolStatus: new Map<string, ToolStatus>([
    ["active", ToolStatus.TOOL_STATUS_ACTIVE],
    ["held", ToolStatus.TOOL_STATUS_HELD],
    ["disabled", ToolStatus.TOOL_STATUS_DISABLED],
  ]),
};

export type BundleField = keyof typeof bundleValues;
