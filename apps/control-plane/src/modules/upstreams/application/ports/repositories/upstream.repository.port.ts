import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { CredentialVersion } from "../../../domain/entities/credential-version.entity.ts";
import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import type { UpstreamKind } from "../../../domain/enums/upstream-kind.enum.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface UpstreamWithCredential {
  upstream: Upstream;
  credential: CredentialVersion | null;
}

export interface UpstreamsPage {
  items: UpstreamWithCredential[];
  totalItems: number;
}

export interface UpstreamRepository {
  /** Throws `UpstreamsErrors.upstreamNameTaken()` when a live upstream already has the name. */
  insert(upstream: Upstream): Promise<void>;

  /** Null when missing or in another workspace; archived upstreams are returned. */
  findById(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null>;

  /** As findById, and locks the row until the transaction ends. */
  findForUpdate(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null>;

  /** Archived upstreams excluded; `kind` null means every kind. */
  list(
    workspaceId: WorkspaceId,
    filter: { kind: UpstreamKind | null },
    pagination: Pagination,
  ): Promise<UpstreamsPage>;

  update(upstream: Upstream): Promise<void>;
}
