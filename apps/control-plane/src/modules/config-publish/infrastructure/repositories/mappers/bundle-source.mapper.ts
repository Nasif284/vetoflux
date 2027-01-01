import type { Prisma } from "../../../../../generated/prisma/client.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { groupBy } from "../../../domain/services/group-by.ts";
import type {
  IConfigSnapshot,
  ISnapshotGrant,
  ISnapshotKey,
  ISnapshotPolicy,
  ISnapshotTool,
  ISnapshotUpstream,
  ISnapshotWorkspace,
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
} as const satisfies Prisma.UpstreamSelect;

type WorkspaceRow = Prisma.WorkspaceGetPayload<{ select: typeof WORKSPACE_COLUMNS }>;
type AgentRow = Prisma.AgentGetPayload<{ select: typeof AGENT_COLUMNS }>;
type UpstreamRow = Prisma.UpstreamGetPayload<{ select: typeof UPSTREAM_COLUMNS }>;

export interface IGrantRow extends ISnapshotGrant {
  agentId: string;
}

export type KeyRow = ISnapshotKey;

export interface IToolRow extends Omit<ISnapshotTool, "approved"> {
  upstreamId: string;
  /** Null when no definition was ever approved, like the schema hash. */
  descriptionHash: Uint8Array | null;
  schemaHash: Uint8Array | null;
}

export interface ICredentialRow {
  upstreamId: string;
  credentialVersion: number;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

export interface IPolicyRow {
  bytes: Uint8Array | null;
  hash: Uint8Array | null;
}

export interface IBundleSourceRows {
  workspace: WorkspaceRow;
  /** Undefined when no version is active. */
  activePolicy: IPolicyRow | undefined;
  agents: AgentRow[];
  grants: IGrantRow[];
  keys: KeyRow[];
  upstreams: UpstreamRow[];
  tools: IToolRow[];
  credentials: ICredentialRow[];
}

export const BundleSourceMapper = {
  toSnapshot(rows: IBundleSourceRows): IConfigSnapshot {
    const credentials = new Map(rows.credentials.map((row) => [row.upstreamId, row]));
    const grants = groupBy(rows.grants, (grant) => grant.agentId);
    const tools = groupBy(rows.tools, (tool) => tool.upstreamId);
    return {
      workspace: toWorkspace(rows.workspace, rows.activePolicy),
      agents: rows.agents.map((agent) => ({
        ...agent,
        grants: (grants.get(agent.id) ?? []).map(toGrant),
      })),
      keys: rows.keys.map(toKey),
      upstreams: rows.upstreams.map((row) =>
        toUpstream(row, tools.get(row.id) ?? [], credentials.get(row.id)),
      ),
    };
  },
};

function toWorkspace(row: WorkspaceRow, policy: IPolicyRow | undefined): ISnapshotWorkspace {
  const { id, configVersion, activePolicyVersionId, ...settings } = row;
  return {
    ...settings,
    id: WorkspaceId.create(id),
    configVersion: ConfigVersion.create(configVersion),
    policyVersionId: activePolicyVersionId,
    policy: toPolicy(policy),
  };
}

function toPolicy(row: IPolicyRow | undefined): ISnapshotPolicy | null {
  if (row === undefined || row.bytes === null || row.hash === null) {
    return null;
  }
  return { bytes: Uint8Array.from(row.bytes), hash: Uint8Array.from(row.hash) };
}

function toGrant(row: IGrantRow): ISnapshotGrant {
  const { upstreamId, toolScope, allowedToolNames, allowedModels, maxOutputTokens } = row;
  return { upstreamId, toolScope, allowedToolNames, allowedModels, maxOutputTokens };
}

function toKey(row: KeyRow): ISnapshotKey {
  return { ...row, keyHash: Uint8Array.from(row.keyHash) };
}

function toUpstream(
  upstream: UpstreamRow,
  tools: readonly IToolRow[],
  current: ICredentialRow | undefined,
): ISnapshotUpstream {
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

function toTool(row: IToolRow): ISnapshotTool {
  const { descriptionHash, schemaHash } = row;
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    readsPrivate: row.readsPrivate,
    readsUntrusted: row.readsUntrusted,
    sendsExternal: row.sendsExternal,
    writesData: row.writesData,
    canReceivePii: row.canReceivePii,
    approved:
      descriptionHash === null || schemaHash === null
        ? null
        : {
            descriptionHash: Uint8Array.from(descriptionHash),
            schemaHash: Uint8Array.from(schemaHash),
          },
  };
}
