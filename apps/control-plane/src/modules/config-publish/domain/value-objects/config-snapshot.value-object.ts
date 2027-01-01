import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigVersion } from "./config-version.value-object.ts";

export interface ISealedCredential {
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

export interface ISnapshotPolicy {
  bytes: Uint8Array;
  /** As stored beside the bytes, not checked against them. */
  hash: Uint8Array;
}

export interface ISnapshotWorkspace {
  id: WorkspaceId;
  configVersion: ConfigVersion;
  status: string;
  timeZone: string;
  /** The active policy version; null until the first one is published. */
  policyVersionId: string | null;
  /** Null when no version is active, and when the active one has no stored bundle. */
  policy: ISnapshotPolicy | null;
  failModeWriteTools: string;
  failModeReadTools: string;
  restoreLlmReplies: boolean;
  dailyBudgetMicros: bigint | null;
}

export interface ISnapshotGrant {
  upstreamId: string;
  toolScope: string;
  allowedToolNames: readonly string[];
  allowedModels: readonly string[];
  maxOutputTokens: number | null;
}

export interface ISnapshotAgent {
  id: string;
  name: string;
  environment: string;
  status: string;
  dailyBudgetMicros: bigint | null;
  sessionBudgetMicros: bigint | null;
  maxIdenticalCalls: number;
  loopWindowSeconds: number;
  maxCallsPerMinute: number;
  maxCallsPerDay: number | null;
  grants: readonly ISnapshotGrant[];
}

export interface ISnapshotKey {
  agentId: string;
  agentArchived: boolean;
  keyHash: Uint8Array;
  mode: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface ISnapshotTool {
  id: string;
  name: string;
  status: string;
  readsPrivate: boolean;
  readsUntrusted: boolean;
  sendsExternal: boolean;
  writesData: boolean;
  canReceivePii: boolean;
  /** Null when no definition was ever approved. */
  approved: { descriptionHash: Uint8Array; schemaHash: Uint8Array } | null;
}

export interface ISnapshotUpstream {
  id: string;
  name: string;
  kind: string;
  provider: string | null;
  baseUrl: string | null;
  transport: string | null;
  authType: string;
  authHeaderName: string | null;
  status: string;
  needsCredential: boolean;
  /** Null when no current credential is stored. */
  credential: { version: number; sealed: ISealedCredential } | null;
  tools: readonly ISnapshotTool[];
}

/** One workspace at one config version: no archived agent, upstream or tool, but every key. */
export interface IConfigSnapshot {
  workspace: ISnapshotWorkspace;
  agents: readonly ISnapshotAgent[];
  keys: readonly ISnapshotKey[];
  upstreams: readonly ISnapshotUpstream[];
}
