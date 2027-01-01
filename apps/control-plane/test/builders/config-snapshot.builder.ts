import type {
  IConfigSnapshot,
  ISnapshotAgent,
  ISnapshotGrant,
  ISnapshotKey,
  ISnapshotTool,
  ISnapshotUpstream,
  ISnapshotWorkspace,
} from "../../src/modules/config-publish/domain/value-objects/config-snapshot.value-object.ts";
import { ConfigVersion } from "../../src/modules/config-publish/domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export const SNAPSHOT_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000aa");
export const SNAPSHOT_AGENT_ID = "0193a5e0-7b1c-7d2e-8f3a-0000000000a1";
export const SNAPSHOT_UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-0000000000b1";

export function aSnapshotGrant(overrides: Partial<ISnapshotGrant> = {}): ISnapshotGrant {
  return {
    upstreamId: SNAPSHOT_UPSTREAM_ID,
    toolScope: "all",
    allowedToolNames: [],
    allowedModels: [],
    maxOutputTokens: null,
    ...overrides,
  };
}

export function aSnapshotAgent(overrides: Partial<ISnapshotAgent> = {}): ISnapshotAgent {
  return {
    id: SNAPSHOT_AGENT_ID,
    name: "support-bot",
    environment: "production",
    status: "active",
    dailyBudgetMicros: null,
    sessionBudgetMicros: null,
    maxIdenticalCalls: 3,
    loopWindowSeconds: 120,
    maxCallsPerMinute: 600,
    maxCallsPerDay: null,
    grants: [aSnapshotGrant()],
    ...overrides,
  };
}

export function aSnapshotKey(
  hashByte: number,
  overrides: Partial<Omit<ISnapshotKey, "keyHash">> = {},
): ISnapshotKey {
  return {
    agentId: SNAPSHOT_AGENT_ID,
    agentArchived: false,
    keyHash: new Uint8Array(32).fill(hashByte),
    mode: "live",
    expiresAt: null,
    revokedAt: null,
    ...overrides,
  };
}

export function aSnapshotTool(overrides: Partial<ISnapshotTool> = {}): ISnapshotTool {
  return {
    id: "0193a5e0-7b1c-7d2e-8f3a-0000000000c1",
    name: "search",
    status: "held",
    readsPrivate: true,
    readsUntrusted: true,
    sendsExternal: true,
    writesData: true,
    canReceivePii: false,
    approved: null,
    ...overrides,
  };
}

export function aSnapshotUpstream(overrides: Partial<ISnapshotUpstream> = {}): ISnapshotUpstream {
  return {
    id: SNAPSHOT_UPSTREAM_ID,
    name: "github-mcp",
    kind: "mcp_remote",
    provider: null,
    baseUrl: "https://mcp.example.com/v1",
    transport: "streamable_http",
    authType: "bearer",
    authHeaderName: null,
    status: "active",
    needsCredential: true,
    credential: {
      version: 2,
      sealed: {
        ciphertext: new Uint8Array(32).fill(7),
        nonce: new Uint8Array(12).fill(8),
        wrappedDek: new Uint8Array(60).fill(9),
        kekId: "local-test-1",
      },
    },
    tools: [aSnapshotTool()],
    ...overrides,
  };
}

export function aConfigSnapshot(
  overrides: Partial<Omit<IConfigSnapshot, "workspace">> & {
    workspace?: Partial<ISnapshotWorkspace>;
  } = {},
): IConfigSnapshot {
  return {
    agents: overrides.agents ?? [aSnapshotAgent()],
    keys: overrides.keys ?? [aSnapshotKey(1)],
    upstreams: overrides.upstreams ?? [aSnapshotUpstream()],
    workspace: {
      id: SNAPSHOT_WORKSPACE_ID,
      configVersion: ConfigVersion.create(5n),
      status: "active",
      timeZone: "UTC",
      policyVersionId: null,
      policy: null,
      failModeWriteTools: "closed",
      failModeReadTools: "open",
      restoreLlmReplies: true,
      dailyBudgetMicros: null,
      ...overrides.workspace,
    },
  };
}
