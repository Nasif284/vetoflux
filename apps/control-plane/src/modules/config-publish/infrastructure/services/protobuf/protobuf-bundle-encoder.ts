import { constantTimeEqual, sha256 } from "@vetoflux/crypto";
import {
  CredentialState,
  encodeWorkspaceConfig,
  LlmProvider,
  Transport,
  type ActiveKey,
  type Agent,
  type Grant,
  type Header,
  type SealedCredential as SealedCredentialMessage,
  type Tool,
  type Upstream,
} from "@vetoflux/proto";
import type {
  IBundleEncoder,
  IEncodedBundle,
} from "../../../application/ports/services/bundle-encoder.port.ts";
import {
  CredentialStates,
  type CredentialState as BundleCredentialState,
} from "../../../domain/enums/credential-state.enum.ts";
import { ConfigPublishErrors } from "../../../domain/errors/config-publish.errors.ts";
import type {
  IBundleAgent,
  IBundleContent,
  BundleKey,
  IBundleUpstream,
} from "../../../domain/value-objects/bundle-content.value-object.ts";
import { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";
import type {
  ISealedCredential,
  ISnapshotGrant,
  ISnapshotTool,
  ISnapshotWorkspace,
} from "../../../domain/value-objects/config-snapshot.value-object.ts";
import { bundleValues } from "./bundle-values.ts";

const NO_BYTES = Buffer.alloc(0);

const CREDENTIAL_STATES: Record<BundleCredentialState, CredentialState> = {
  [CredentialStates.NONE]: CredentialState.CREDENTIAL_STATE_NONE,
  [CredentialStates.SEALED]: CredentialState.CREDENTIAL_STATE_SEALED,
  [CredentialStates.UNAVAILABLE]: CredentialState.CREDENTIAL_STATE_UNAVAILABLE,
};

interface IBundlePolicy {
  versionId: string;
  bytes: Buffer;
  hash: Buffer;
}

export class ProtobufBundleEncoder implements IBundleEncoder {
  encode(content: IBundleContent): IEncodedBundle {
    const policy = toPolicy(content.workspace);
    const bytes = encodeWorkspaceConfig({
      header: toHeader(content, policy),
      agents: content.agents.map(toAgent),
      upstreams: content.upstreams.map(toUpstream),
      policyBundle: policy.bytes,
    });
    return { bytes, hash: BundleHash.create(sha256(bytes)) };
  }
}

// Security: an unknown value stops the bundle, so it never reaches the gateway as "unspecified".
function known<Value>(table: ReadonlyMap<string, Value>, stored: string, field: string): Value {
  const value = table.get(stored);
  if (value === undefined) {
    throw ConfigPublishErrors.bundleValueUnknown(field);
  }
  return value;
}

// Security: a version without its exact bytes stops the bundle, so the last good policy stays.
function toPolicy({ policyVersionId, policy }: ISnapshotWorkspace): IBundlePolicy {
  if (policyVersionId === null) {
    return { versionId: "", bytes: NO_BYTES, hash: NO_BYTES };
  }
  if (
    policy === null ||
    policy.bytes.length === 0 ||
    !constantTimeEqual(sha256(policy.bytes), policy.hash)
  ) {
    throw ConfigPublishErrors.activePolicyUnusable();
  }
  return {
    versionId: policyVersionId,
    bytes: Buffer.from(policy.bytes),
    hash: Buffer.from(policy.hash),
  };
}

function toHeader({ workspace, publishedAt }: IBundleContent, policy: IBundlePolicy): Header {
  return {
    workspaceId: workspace.id.value,
    configVersion: workspace.configVersion.value,
    policyVersionId: policy.versionId,
    policyBundleHash: policy.hash,
    failModeWriteTools: known(bundleValues.failMode, workspace.failModeWriteTools, "fail mode"),
    failModeReadTools: known(bundleValues.failMode, workspace.failModeReadTools, "fail mode"),
    publishedAt: toTimestamp(publishedAt),
    timeZone: workspace.timeZone,
    restoreLlmReplies: workspace.restoreLlmReplies,
    dailyBudgetMicros: workspace.dailyBudgetMicros ?? undefined,
    status: known(bundleValues.workspaceStatus, workspace.status, "workspace status"),
  };
}

function toAgent(agent: IBundleAgent): Agent {
  return {
    id: agent.id,
    name: agent.name,
    environment: known(bundleValues.environment, agent.environment, "agent environment"),
    status: known(bundleValues.agentStatus, agent.status, "agent status"),
    dailyBudgetMicros: agent.dailyBudgetMicros ?? undefined,
    sessionBudgetMicros: agent.sessionBudgetMicros ?? undefined,
    maxIdenticalCalls: agent.maxIdenticalCalls,
    loopWindowSeconds: agent.loopWindowSeconds,
    maxCallsPerMinute: agent.maxCallsPerMinute,
    maxCallsPerDay: agent.maxCallsPerDay ?? undefined,
    keys: agent.keys.map(toActiveKey),
    grants: agent.grants.map(toGrant),
  };
}

function toActiveKey(key: BundleKey): ActiveKey {
  return {
    keyHash: Buffer.from(key.keyHash),
    mode: known(bundleValues.keyMode, key.mode, "key mode"),
    expiresAt: key.expiresAt === null ? undefined : toTimestamp(key.expiresAt),
  };
}

function toGrant(grant: ISnapshotGrant): Grant {
  return {
    upstreamId: grant.upstreamId,
    toolScope: known(bundleValues.toolScope, grant.toolScope, "tool scope"),
    allowedToolNames: [...grant.allowedToolNames],
    allowedModels: [...grant.allowedModels],
    maxOutputTokens: grant.maxOutputTokens ?? undefined,
  };
}

function toUpstream(upstream: IBundleUpstream): Upstream {
  const { provider, transport, credential } = upstream;
  return {
    id: upstream.id,
    name: upstream.name,
    kind: known(bundleValues.upstreamKind, upstream.kind, "upstream kind"),
    provider:
      provider === null
        ? LlmProvider.LLM_PROVIDER_UNSPECIFIED
        : known(bundleValues.llmProvider, provider, "LLM provider"),
    baseUrl: upstream.baseUrl ?? "",
    transport:
      transport === null
        ? Transport.TRANSPORT_UNSPECIFIED
        : known(bundleValues.transport, transport, "transport"),
    authType: known(bundleValues.authType, upstream.authType, "auth type"),
    authHeaderName: upstream.authHeaderName ?? "",
    status: known(bundleValues.upstreamStatus, upstream.status, "upstream status"),
    credentialState: CREDENTIAL_STATES[upstream.credentialState],
    credential: credential === null ? undefined : toSealedCredential(credential),
    credentialVersion: upstream.credentialVersion,
    tools: upstream.tools.map(toTool),
  };
}

function toSealedCredential(credential: ISealedCredential): SealedCredentialMessage {
  return {
    ciphertext: Buffer.from(credential.ciphertext),
    nonce: Buffer.from(credential.nonce),
    wrappedDek: Buffer.from(credential.wrappedDek),
    kekId: credential.kekId,
  };
}

function toTool({ approved, ...tool }: ISnapshotTool): Tool {
  return {
    id: tool.id,
    name: tool.name,
    status: known(bundleValues.toolStatus, tool.status, "tool status"),
    readsPrivate: tool.readsPrivate,
    readsUntrusted: tool.readsUntrusted,
    sendsExternal: tool.sendsExternal,
    writesData: tool.writesData,
    canReceivePii: tool.canReceivePii,
    approvedDescriptionHash: approved === null ? NO_BYTES : Buffer.from(approved.descriptionHash),
    approvedSchemaHash: approved === null ? NO_BYTES : Buffer.from(approved.schemaHash),
  };
}

function toTimestamp(time: Date): { seconds: bigint; nanos: number } {
  const ms = time.getTime();
  const seconds = Math.floor(ms / 1000);
  return { seconds: BigInt(seconds), nanos: (ms - seconds * 1000) * 1_000_000 };
}
