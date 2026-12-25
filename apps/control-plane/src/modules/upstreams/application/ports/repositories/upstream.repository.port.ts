import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { CredentialVersion } from "../../../domain/entities/credential-version.entity.ts";
import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import type { UpstreamKind } from "../../../domain/enums/upstream-kind.enum.ts";
import type { UpstreamSyncFailure } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface UpstreamWithCredential {
  upstream: Upstream;
  credential: CredentialVersion | null;
}

export interface UpstreamsPage {
  items: UpstreamWithCredential[];
  totalItems: number;
}

export type UpstreamSyncResult =
  { outcome: "synced"; syncedAt: Date } | { outcome: "failed"; failure: UpstreamSyncFailure };

export interface UpstreamRepository {
  insert(upstream: Upstream): Promise<void>;

  findById(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null>;

  findForUpdate(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null>;

  list(
    workspaceId: WorkspaceId,
    filter: { kind: UpstreamKind | null },
    pagination: Pagination,
  ): Promise<UpstreamsPage>;

  update(upstream: Upstream): Promise<void>;

  /** Moves the status between active and unreachable; a disabled upstream stays disabled. */
  markSyncResult(
    workspaceId: WorkspaceId,
    id: UpstreamId,
    result: UpstreamSyncResult,
  ): Promise<void>;
}
