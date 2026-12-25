import type { Prisma } from "../../../../../generated/prisma/client.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type {
  ConfigSnapshot,
  SnapshotGrant,
  SnapshotKey,
  SnapshotTool,
  SnapshotUpstream,
  SnapshotWorkspace,
} from "../../../domain/value-objects/config-snapshot.value-object.ts";
import { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";

// Stored by the upstreams module, whose enum this module may not import.
const NO_CREDENTIAL_AUTH_TYPE = "none";

export const WORKSPACE_COLUMNS = {
  id: true,
  configVersion: true,
  status: true,
  timeZone: true,
  activePolicyVersionId: true,
  failModeWriteTools: true,
  failModeReadTools: true,
  restoreLlmReplies: true,
  dailyBudgetMicros: true,
} as const satisfies Prisma.WorkspaceSelect;

export const AGENT_COLUMNS = {
  id: true,
  name: true,
  environment: true,
  status: true,
  dailyBudgetMicros: true,
  sessionBudgetMicros: true,
  maxIdenticalCalls: true,
  loopWindowSeconds: true,
  maxCallsPerMinute: true,
  maxCallsPerDay: true,
} as const satisfies Prisma.AgentSelect;

export const KEY_COLUMNS = {
  agentId: true,
  keyHash: true,
  mode: true,
  expiresAt: true,
  revokedAt: true,
  agent: { select: { archivedAt: true } },
} as const satisfies Prisma.AgentKeySelect;

export const UPSTREAM_COLUMNS = {
  id: true,
  name: true,
  kind: true,
  provider: true,
  baseUrl: true,
  transport: true,
  authType: true,
  authHeaderName: true,
  status: true,
  tools: {
    where: { archivedAt: null },
    select: {
      id: true,
      name: true,
      status: true,
      readsPrivate: true,
      readsUntrusted: true,
      sendsExternal: true,
      writesData: true,
      canReceivePii: true,
      approvedFingerprint: { select: { descriptionHash: true, schemaHash: true } },
    },
    orderBy: { id: "asc" },
  },
} as const satisfies Prisma.UpstreamSelect;

type WorkspaceRow = Prisma.WorkspaceGetPayload<{ select: typeof WORKSPACE_COLUMNS }>;
type AgentRow = Prisma.AgentGetPayload<{ select: typeof AGENT_COLUMNS }>;
type KeyRow = Prisma.AgentKeyGetPayload<{ select: typeof KEY_COLUMNS }>;
type UpstreamRow = Prisma.UpstreamGetPayload<{ select: typeof UPSTREAM_COLUMNS }>;
type ToolRow = UpstreamRow["tools"][number];

export interface GrantRow extends SnapshotGrant {
  agentId: string;
}

export interface CredentialRow {
  upstreamId: string;
  credentialVersion: number;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

export interface BundleSourceRows {
  workspace: WorkspaceRow;
  agents: AgentRow[];
  grants: GrantRow[];
  keys: KeyRow[];
  upstreams: UpstreamRow[];
  credentials: CredentialRow[];
}

export const BundleSourceMapper = {
  toSnapshot(rows: BundleSourceRows): ConfigSnapshot {
    const credentials = new Map(rows.credentials.map((row) => [row.upstreamId, row]));
    return {
      workspace: toWorkspace(rows.workspace),
      agents: rows.agents.map((agent) => ({
        ...agent,
        grants: rows.grants.filter((grant) => grant.agentId === agent.id).map(toGrant),
      })),
      keys: rows.keys.map(toKey),
      upstreams: rows.upstreams.map((row) => toUpstream(row, credentials.get(row.id))),
    };
  },
};

function toWorkspace(row: WorkspaceRow): SnapshotWorkspace {
  const { id, configVersion, activePolicyVersionId, ...settings } = row;
  return {
    ...settings,
    id: WorkspaceId.create(id),
    configVersion: ConfigVersion.create(configVersion),
    policyVersionId: activePolicyVersionId,
  };
}

function toGrant(row: GrantRow): SnapshotGrant {
  const { upstreamId, toolScope, allowedToolNames, allowedModels, maxOutputTokens } = row;
  return { upstreamId, toolScope, allowedToolNames, allowedModels, maxOutputTokens };
}

function toKey({ agent, keyHash, ...key }: KeyRow): SnapshotKey {
  return { ...key, keyHash: Uint8Array.from(keyHash), agentArchived: agent.archivedAt !== null };
}

function toUpstream(
  { tools, ...upstream }: UpstreamRow,
  current: CredentialRow | undefined,
): SnapshotUpstream {
  return {
    ...upstream,
    needsCredential: upstream.authType !== NO_CREDENTIAL_AUTH_TYPE,
    credential:
      current === undefined
        ? null
        : {
            version: current.credentialVersion,
            sealed: {
              ciphertext: Uint8Array.from(current.ciphertext),
              nonce: Uint8Array.from(current.nonce),
              wrappedDek: Uint8Array.from(current.wrappedDek),
              kekId: current.kekId,
            },
          },
    tools: tools.map(toTool),
  };
}

function toTool({ approvedFingerprint, ...tool }: ToolRow): SnapshotTool {
  return {
    ...tool,
    approved:
      approvedFingerprint === null
        ? null
        : {
            descriptionHash: Uint8Array.from(approvedFingerprint.descriptionHash),
            schemaHash: Uint8Array.from(approvedFingerprint.schemaHash),
          },
  };
}
