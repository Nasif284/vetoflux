import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigVersion } from "./config-version.value-object.ts";

export interface SealedCredential {
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

export interface SnapshotWorkspace {
  id: WorkspaceId;
  configVersion: ConfigVersion;
  status: string;
  timeZone: string;
  policyVersionId: string | null;
  failModeWriteTools: string;
  failModeReadTools: string;
  restoreLlmReplies: boolean;
  dailyBudgetMicros: bigint | null;
}

export interface SnapshotGrant {
  upstreamId: string;
  toolScope: string;
  allowedToolNames: readonly string[];
  allowedModels: readonly string[];
  maxOutputTokens: number | null;
}

export interface SnapshotAgent {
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
  grants: readonly SnapshotGrant[];
}

export interface SnapshotKey {
  agentId: string;
  agentArchived: boolean;
  keyHash: Uint8Array;
  mode: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface SnapshotTool {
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

export interface SnapshotUpstream {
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
  credential: { version: number; sealed: SealedCredential } | null;
  tools: readonly SnapshotTool[];
}

/** One workspace at one config version: no archived agent, upstream or tool, but every key. */
export interface ConfigSnapshot {
  workspace: SnapshotWorkspace;
  agents: readonly SnapshotAgent[];
  keys: readonly SnapshotKey[];
  upstreams: readonly SnapshotUpstream[];
}
