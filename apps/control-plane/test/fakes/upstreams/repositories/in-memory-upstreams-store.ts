import { Upstream } from "../../../../src/modules/upstreams/domain/entities/upstream.entity.ts";
import type { ConfigChange } from "../../../../src/modules/upstreams/application/ports/repositories/config-change-outbox.repository.port.ts";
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

export interface UpstreamsStoreSnapshot {
  upstreams: Map<string, Upstream>;
  credentials: NewCredentialVersion[];
  grants: StoredGrant[];
  configVersion: bigint;
  publications: StoredPublication[];
  configChanges: ConfigChange[];
}

export function copyUpstream(upstream: Upstream): Upstream {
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
  });
}

export class InMemoryUpstreamsStore {
  upstreams = new Map<string, Upstream>();
  credentials: NewCredentialVersion[] = [];
  grants: StoredGrant[] = [];
  configVersion = 0n;
  publications: StoredPublication[] = [];
  configChanges: ConfigChange[] = [];

  snapshot(): UpstreamsStoreSnapshot {
    return {
      upstreams: new Map(this.upstreams),
      credentials: [...this.credentials],
      grants: [...this.grants],
      configVersion: this.configVersion,
      publications: [...this.publications],
      configChanges: [...this.configChanges],
    };
  }

  restore(snapshot: UpstreamsStoreSnapshot): void {
    this.upstreams = new Map(snapshot.upstreams);
    this.credentials = [...snapshot.credentials];
    this.grants = [...snapshot.grants];
    this.configVersion = snapshot.configVersion;
    this.publications = [...snapshot.publications];
    this.configChanges = [...snapshot.configChanges];
  }

  isEmpty(): boolean {
    return (
      this.upstreams.size === 0 &&
      this.credentials.length === 0 &&
      this.grants.length === 0 &&
      this.publications.length === 0 &&
      this.configChanges.length === 0
    );
  }
}
