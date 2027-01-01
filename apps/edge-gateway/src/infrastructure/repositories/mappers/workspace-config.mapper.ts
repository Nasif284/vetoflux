import { sha256 } from "@vetoflux/crypto";
import {
  AgentStatus as AgentStatusMessage,
  AuthType as AuthTypeMessage,
  CredentialState as CredentialStateMessage,
  Environment,
  FailMode,
  KeyMode as KeyModeMessage,
  LlmProvider,
  ToolScope as ToolScopeMessage,
  ToolStatus as ToolStatusMessage,
  Transport,
  UpstreamKind as UpstreamKindMessage,
  UpstreamStatus as UpstreamStatusMessage,
  WorkspaceStatus as WorkspaceStatusMessage,
  type ActiveKey,
  type Agent as AgentMessage,
  type Grant,
  type SealedCredential,
  type Tool,
  type Upstream as UpstreamMessage,
  type WorkspaceConfig as WorkspaceConfigMessage,
} from "@vetoflux/proto";
import { Agent, type IAgentKeyEntry, type IGrant } from "../../../domain/entities/agent.entity.ts";
import {
  Upstream,
  type IApprovedHashes,
  type ISealedCredential,
  type ITool,
  type IToolLabels,
} from "../../../domain/entities/upstream.entity.ts";
import {
  WorkspaceConfig,
  type IPolicyBundle,
} from "../../../domain/entities/workspace-config.entity.ts";
import {
  AgentEnvironments,
  type AgentEnvironment,
} from "../../../domain/enums/agent-environment.enum.ts";
import { AgentStatuses, type AgentStatus } from "../../../domain/enums/agent-status.enum.ts";
import { AuthTypes, type AuthType } from "../../../domain/enums/auth-type.enum.ts";
import {
  CredentialStates,
  type CredentialState,
} from "../../../domain/enums/credential-state.enum.ts";
import { KeyModes, type KeyMode } from "../../../domain/enums/key-mode.enum.ts";
import { ToolScopes, type ToolScope } from "../../../domain/enums/tool-scope.enum.ts";
import { ToolStatuses, type ToolStatus } from "../../../domain/enums/tool-status.enum.ts";
import { UpstreamKinds, type UpstreamKind } from "../../../domain/enums/upstream-kind.enum.ts";
import {
  UpstreamStatuses,
  type UpstreamStatus,
} from "../../../domain/enums/upstream-status.enum.ts";
import {
  UpstreamTransports,
  type UpstreamTransport,
} from "../../../domain/enums/upstream-transport.enum.ts";
import {
  WorkspaceStatuses,
  type WorkspaceStatus,
} from "../../../domain/enums/workspace-status.enum.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

const NANOS_PER_MS = 1_000_000;

const WORKSPACE_STATUSES = new Map<number, WorkspaceStatus>([
  [WorkspaceStatusMessage.WORKSPACE_STATUS_ACTIVE, WorkspaceStatuses.ACTIVE],
  [WorkspaceStatusMessage.WORKSPACE_STATUS_SUSPENDED, WorkspaceStatuses.SUSPENDED],
  [WorkspaceStatusMessage.WORKSPACE_STATUS_ARCHIVED, WorkspaceStatuses.ARCHIVED],
]);
const AGENT_STATUSES = new Map<number, AgentStatus>([
  [AgentStatusMessage.AGENT_STATUS_ACTIVE, AgentStatuses.ACTIVE],
  [AgentStatusMessage.AGENT_STATUS_PAUSED, AgentStatuses.PAUSED],
]);
const AGENT_ENVIRONMENTS = new Map<number, AgentEnvironment>([
  [Environment.ENVIRONMENT_PRODUCTION, AgentEnvironments.PRODUCTION],
  [Environment.ENVIRONMENT_STAGING, AgentEnvironments.STAGING],
  [Environment.ENVIRONMENT_DEVELOPMENT, AgentEnvironments.DEVELOPMENT],
]);
const KEY_MODES = new Map<number, KeyMode>([
  [KeyModeMessage.KEY_MODE_LIVE, KeyModes.LIVE],
  [KeyModeMessage.KEY_MODE_TEST, KeyModes.TEST],
]);
const TOOL_SCOPES = new Map<number, ToolScope>([
  [ToolScopeMessage.TOOL_SCOPE_ALL, ToolScopes.ALL],
  [ToolScopeMessage.TOOL_SCOPE_LISTED, ToolScopes.LISTED],
]);
const UPSTREAM_KINDS = new Map<number, UpstreamKind>([
  [UpstreamKindMessage.UPSTREAM_KIND_MCP_REMOTE, UpstreamKinds.MCP_REMOTE],
  [UpstreamKindMessage.UPSTREAM_KIND_MCP_LOCAL, UpstreamKinds.MCP_LOCAL],
  [UpstreamKindMessage.UPSTREAM_KIND_LLM_PROVIDER, UpstreamKinds.LLM_PROVIDER],
]);
// Null stands for "unset"; the Upstream entity refuses it where a transport is needed.
const TRANSPORTS = new Map<number, UpstreamTransport | null>([
  [Transport.TRANSPORT_UNSPECIFIED, null],
  [Transport.TRANSPORT_STREAMABLE_HTTP, UpstreamTransports.STREAMABLE_HTTP],
  [Transport.TRANSPORT_SSE, UpstreamTransports.SSE],
  [Transport.TRANSPORT_STDIO, UpstreamTransports.STDIO],
]);
const AUTH_TYPES = new Map<number, AuthType>([
  [AuthTypeMessage.AUTH_TYPE_NONE, AuthTypes.NONE],
  [AuthTypeMessage.AUTH_TYPE_BEARER, AuthTypes.BEARER],
  [AuthTypeMessage.AUTH_TYPE_CUSTOM_HEADER, AuthTypes.CUSTOM_HEADER],
  [AuthTypeMessage.AUTH_TYPE_BASIC, AuthTypes.BASIC],
]);
const UPSTREAM_STATUSES = new Map<number, UpstreamStatus>([
  [UpstreamStatusMessage.UPSTREAM_STATUS_ACTIVE, UpstreamStatuses.ACTIVE],
  [UpstreamStatusMessage.UPSTREAM_STATUS_UNREACHABLE, UpstreamStatuses.UNREACHABLE],
  [UpstreamStatusMessage.UPSTREAM_STATUS_DISABLED, UpstreamStatuses.DISABLED],
]);
const CREDENTIAL_STATES = new Map<number, CredentialState>([
  [CredentialStateMessage.CREDENTIAL_STATE_NONE, CredentialStates.NONE],
  [CredentialStateMessage.CREDENTIAL_STATE_SEALED, CredentialStates.SEALED],
  [CredentialStateMessage.CREDENTIAL_STATE_UNAVAILABLE, CredentialStates.UNAVAILABLE],
]);
const TOOL_STATUSES = new Map<number, ToolStatus>([
  [ToolStatusMessage.TOOL_STATUS_ACTIVE, ToolStatuses.ACTIVE],
  [ToolStatusMessage.TOOL_STATUS_HELD, ToolStatuses.HELD],
  [ToolStatusMessage.TOOL_STATUS_DISABLED, ToolStatuses.DISABLED],
]);
const FAIL_MODES = new Set<number>([FailMode.FAIL_MODE_CLOSED, FailMode.FAIL_MODE_OPEN]);
const LLM_PROVIDERS = new Set<number>([
  LlmProvider.LLM_PROVIDER_OPENAI,
  LlmProvider.LLM_PROVIDER_ANTHROPIC,
  LlmProvider.LLM_PROVIDER_GEMINI,
]);

/** Throws configInvalid on anything the gateway does not know or cannot trust. */
export function toWorkspaceConfig(message: WorkspaceConfigMessage): WorkspaceConfig {
  const { header, agents, upstreams } = message;
  if (header === undefined) {
    throw EdgeGatewayErrors.configInvalid("the bundle has no header");
  }
  // Security: only checked, never used: a call without a verdict is blocked even if they say open.
  requireKnown(FAIL_MODES, header.failModeWriteTools, "fail mode");
  requireKnown(FAIL_MODES, header.failModeReadTools, "fail mode");
  return WorkspaceConfig.create({
    workspaceId: WorkspaceId.create(header.workspaceId),
    version: ConfigVersion.create(header.configVersion),
    status: known(WORKSPACE_STATUSES, header.status, "workspace status"),
    policyVersionId: textOrNull(header.policyVersionId),
    policyBundle: toPolicyBundle(header.policyBundleHash, message.policyBundle),
    agents: agents.map(toAgent),
    upstreams: upstreams.map(toUpstream),
  });
}

function toPolicyBundle(hash: Uint8Array, bytes: Uint8Array): IPolicyBundle | null {
  if (hash.length === 0 && bytes.length === 0) {
    return null;
  }
  // Security: S2 must never get a policy other than the one the header names.
  if (bytes.length === 0 || Buffer.compare(sha256(bytes), hash) !== 0) {
    throw EdgeGatewayErrors.configInvalid("the policy does not match its hash");
  }
  return { hash, bytes };
}

function toAgent(message: AgentMessage): Agent {
  return Agent.create({
    id: message.id,
    name: message.name,
    environment: known(AGENT_ENVIRONMENTS, message.environment, "agent environment"),
    status: known(AGENT_STATUSES, message.status, "agent status"),
    keys: message.keys.map(toKey),
    grants: message.grants.map(toGrant),
  });
}

function toKey({ keyHash, mode, expiresAt }: ActiveKey): IAgentKeyEntry {
  return {
    hash: keyHash,
    mode: known(KEY_MODES, mode, "key mode"),
    expiresAt: expiresAt === undefined ? null : toDate(expiresAt),
  };
}

function toGrant({ upstreamId, toolScope, allowedToolNames }: Grant): IGrant {
  return {
    upstreamId,
    toolScope: known(TOOL_SCOPES, toolScope, "tool scope"),
    allowedToolNames,
  };
}

function toUpstream(message: UpstreamMessage): Upstream {
  const kind = known(UPSTREAM_KINDS, message.kind, "upstream kind");
  const isProviderUnset = message.provider === LlmProvider.LLM_PROVIDER_UNSPECIFIED;
  if (kind === UpstreamKinds.LLM_PROVIDER || !isProviderUnset) {
    requireKnown(LLM_PROVIDERS, message.provider, "LLM provider");
  }
  return Upstream.create({
    id: message.id,
    name: message.name,
    kind,
    baseUrl: textOrNull(message.baseUrl),
    transport: known(TRANSPORTS, message.transport, "transport"),
    authType: known(AUTH_TYPES, message.authType, "auth type"),
    authHeaderName: textOrNull(message.authHeaderName),
    status: known(UPSTREAM_STATUSES, message.status, "upstream status"),
    credentialState: known(CREDENTIAL_STATES, message.credentialState, "credential state"),
    credential: toCredential(message.credential),
    credentialVersion: message.credentialVersion,
    tools: message.tools.map(toTool),
  });
}

function toCredential(message: SealedCredential | undefined): ISealedCredential | null {
  if (message === undefined) {
    return null;
  }
  const { ciphertext, nonce, wrappedDek, kekId } = message;
  return { ciphertext, nonce, wrappedDek, kekId };
}

function toTool(message: Tool): ITool {
  return {
    id: message.id,
    name: message.name,
    status: known(TOOL_STATUSES, message.status, "tool status"),
    labels: toLabels(message),
    approved: toApprovedHashes(message),
  };
}

// Security: an unset label counts as true, the value that restricts the tool.
function toLabels(message: Tool): IToolLabels {
  return {
    readsPrivate: message.readsPrivate ?? true,
    readsUntrusted: message.readsUntrusted ?? true,
    sendsExternal: message.sendsExternal ?? true,
    writesData: message.writesData ?? true,
    canReceivePii: message.canReceivePii,
  };
}

// Only one empty hash is not "never approved": the entity refuses it by its length.
function toApprovedHashes({
  approvedDescriptionHash: descriptionHash,
  approvedSchemaHash: schemaHash,
}: Tool): IApprovedHashes | null {
  return descriptionHash.length === 0 && schemaHash.length === 0
    ? null
    : { descriptionHash, schemaHash };
}

function known<Value>(table: ReadonlyMap<number, Value>, value: number, field: string): Value {
  const mapped = table.get(value);
  if (mapped === undefined) {
    throw unknownValue(field);
  }
  return mapped;
}

// For values no rule reads yet: a bundle from a newer contract must still not load.
function requireKnown(values: ReadonlySet<number>, value: number, field: string): void {
  if (!values.has(value)) {
    throw unknownValue(field);
  }
}

function unknownValue(field: string): Error {
  return EdgeGatewayErrors.configInvalid(`unknown or unset ${field}`);
}

function textOrNull(text: string): string | null {
  return text === "" ? null : text;
}

// Rounded down, so a key never lives longer than it should.
function toDate({ seconds, nanos }: { seconds: bigint; nanos: number }): Date {
  return new Date(Number(seconds) * 1_000 + Math.floor(nanos / NANOS_PER_MS));
}
