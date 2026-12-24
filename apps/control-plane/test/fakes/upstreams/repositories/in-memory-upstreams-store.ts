import { ToolFingerprint } from "../../../../src/modules/upstreams/domain/entities/tool-fingerprint.entity.ts";
import {
  Tool,
  type RestoreToolInput,
} from "../../../../src/modules/upstreams/domain/entities/tool.entity.ts";
import {
  Upstream,
  type RestoreUpstreamInput,
} from "../../../../src/modules/upstreams/domain/entities/upstream.entity.ts";
import type { UpstreamSyncFailure } from "../../../../src/modules/upstreams/domain/enums/upstream-sync-failure.enum.ts";
import type { ConfigChange } from "../../../../src/modules/upstreams/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { ToolChange } from "../../../../src/modules/upstreams/application/ports/repositories/tool-change-outbox.repository.port.ts";
import type { NewCredentialVersion } from "../../../../src/modules/upstreams/application/ports/repositories/upstream-credential.repository.port.ts";
import type { ConfigPublicationReason } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";

export interface StoredGrant {
  workspaceId: string;
  upstreamId: string;
  agentId: string;
  agentName: string;
  agentArchived: boolean;
}

export interface StoredPublication {
  reason: ConfigPublicationReason;
  configVersion: bigint;
}

export interface StoredTool {
  workspaceId: string;
  tool: Tool;
}

export interface StoredFingerprint {
  workspaceId: string;
  fingerprint: ToolFingerprint;
}

export interface UpstreamsStoreSnapshot {
  upstreams: Map<string, Upstream>;
  credentials: NewCredentialVersion[];
  grants: StoredGrant[];
  configVersion: bigint;
  publications: StoredPublication[];
  configChanges: ConfigChange[];
  tools: Map<string, StoredTool>;
  fingerprints: Map<string, StoredFingerprint>;
  toolChanges: ToolChange[];
  lastErrors: Map<string, UpstreamSyncFailure>;
}

export function copyUpstream(
  upstream: Upstream,
  changes: Partial<RestoreUpstreamInput> = {},
): Upstream {
  return Upstream.restore({
    id: upstream.id,
    workspaceId: upstream.workspaceId,
    name: upstream.name,
    kind: upstream.kind,
    provider: upstream.provider,
    baseUrl: upstream.baseUrl,
    transport: upstream.transport,
    authType: upstream.authType,
    authHeaderName: upstream.authHeaderName,
    status: upstream.status,
    lastSyncedAt: upstream.lastSyncedAt,
    createdBy: upstream.createdBy,
    updatedBy: upstream.updatedBy,
    createdAt: upstream.createdAt,
    updatedAt: upstream.updatedAt,
    archivedAt: upstream.archivedAt,
    version: upstream.version,
    ...changes,
  });
}

export function copyTool(tool: Tool, changes: Partial<RestoreToolInput> = {}): Tool {
  return Tool.restore({
    id: tool.id,
    upstreamId: tool.upstreamId,
    name: tool.name,
    title: tool.title,
    currentFingerprintId: tool.currentFingerprintId,
    approvedFingerprintId: tool.approvedFingerprintId,
    status: tool.status,
    labels: tool.labels,
    labelSource: tool.labelSource,
    firstSeenAt: tool.firstSeenAt,
    lastSeenAt: tool.lastSeenAt,
    createdAt: tool.createdAt,
    updatedAt: tool.updatedAt,
    archivedAt: tool.archivedAt,
    version: tool.version,
    ...changes,
  });
}

export function copyFingerprint(fingerprint: ToolFingerprint): ToolFingerprint {
  return ToolFingerprint.restore({
    id: fingerprint.id,
    toolId: fingerprint.toolId,
    hashes: fingerprint.hashes,
    definition: fingerprint.definition,
    status: fingerprint.status,
    reviewedBy: fingerprint.reviewedBy,
    reviewedAt: fingerprint.reviewedAt,
    createdAt: fingerprint.createdAt,
  });
}

export class InMemoryUpstreamsStore {
  upstreams = new Map<string, Upstream>();
  credentials: NewCredentialVersion[] = [];
  grants: StoredGrant[] = [];
  configVersion = 0n;
  publications: StoredPublication[] = [];
  configChanges: ConfigChange[] = [];
  tools = new Map<string, StoredTool>();
  fingerprints = new Map<string, StoredFingerprint>();
  toolChanges: ToolChange[] = [];
  lastErrors = new Map<string, UpstreamSyncFailure>();

  snapshot(): UpstreamsStoreSnapshot {
    return {
      upstreams: new Map(this.upstreams),
      credentials: [...this.credentials],
      grants: [...this.grants],
      configVersion: this.configVersion,
      publications: [...this.publications],
      configChanges: [...this.configChanges],
      tools: new Map(this.tools),
      fingerprints: new Map(this.fingerprints),
      toolChanges: [...this.toolChanges],
      lastErrors: new Map(this.lastErrors),
    };
  }

  restore(snapshot: UpstreamsStoreSnapshot): void {
    this.upstreams = new Map(snapshot.upstreams);
    this.credentials = [...snapshot.credentials];
    this.grants = [...snapshot.grants];
    this.configVersion = snapshot.configVersion;
    this.publications = [...snapshot.publications];
    this.configChanges = [...snapshot.configChanges];
    this.tools = new Map(snapshot.tools);
    this.fingerprints = new Map(snapshot.fingerprints);
    this.toolChanges = [...snapshot.toolChanges];
    this.lastErrors = new Map(snapshot.lastErrors);
  }

  isEmpty(): boolean {
    return (
      this.upstreams.size === 0 &&
      this.credentials.length === 0 &&
      this.grants.length === 0 &&
      this.publications.length === 0 &&
      this.configChanges.length === 0 &&
      this.tools.size === 0 &&
      this.fingerprints.size === 0 &&
      this.toolChanges.length === 0
    );
  }
}
