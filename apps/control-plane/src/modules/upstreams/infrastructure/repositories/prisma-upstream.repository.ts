import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { isUniqueViolationOf } from "../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IUpstreamRepository,
  IUpstreamsPage,
  UpstreamSyncResult,
} from "../../application/ports/repositories/upstream.repository.port.ts";
import type { Upstream } from "../../domain/entities/upstream.entity.ts";
import type { UpstreamKind } from "../../domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../domain/enums/upstream-status.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import {
  CREDENTIAL_METADATA_SELECT,
  CredentialVersionMapper,
} from "./mappers/credential-version.mapper.ts";
import { UpstreamMapper } from "./mappers/upstream.mapper.ts";

const LIVE_NAME_UNIQUE_INDEX = "uq_upstreams__workspace_id__name__live";

export class PrismaUpstreamRepository implements IUpstreamRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async insert(upstream: Upstream): Promise<void> {
    try {
      await this.#tx.$executeRaw`
        INSERT INTO upstreams (id, workspace_id, name, kind, provider, base_url, transport,
                               auth_type, auth_header_name, status, created_by, updated_by,
                               created_at, updated_at, version)
        VALUES (${upstream.id.value}::uuid, ${upstream.workspaceId.value}::uuid,
                ${upstream.name.value}, ${upstream.kind}, ${upstream.provider},
                ${upstream.baseUrl?.value ?? null}, ${upstream.transport}, ${upstream.authType},
                ${upstream.authHeaderName?.value ?? null}, ${upstream.status},
                ${upstream.createdBy?.value ?? null}::uuid, ${upstream.updatedBy?.value ?? null}::uuid,
                ${upstream.createdAt}::timestamptz, ${upstream.updatedAt}::timestamptz,
                ${upstream.version})`;
    } catch (error) {
      if (isUniqueViolationOf(error, LIVE_NAME_UNIQUE_INDEX)) {
        // Security: no `cause`, so the database's message never reaches a log or a response.
        throw UpstreamsErrors.upstreamNameTaken();
      }
      throw error;
    }
  }

  async findById(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null> {
    const row = await this.#tx.upstream.findFirst({
      where: { id: id.value, workspaceId: workspaceId.value },
    });
    return row === null ? null : UpstreamMapper.toDomain(row);
  }

  async findForUpdate(workspaceId: WorkspaceId, id: UpstreamId): Promise<Upstream | null> {
    // Prisma has no FOR UPDATE, so lock, then read. The lock is held until the transaction ends.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM upstreams
      WHERE id = ${id.value}::uuid AND workspace_id = ${workspaceId.value}::uuid
      FOR UPDATE`;
    if (locked.length === 0) {
      return null;
    }
    return this.findById(workspaceId, id);
  }

  async list(
    workspaceId: WorkspaceId,
    filter: { kind: UpstreamKind | null },
    pagination: Pagination,
  ): Promise<IUpstreamsPage> {
    const where: Prisma.UpstreamWhereInput = {
      workspaceId: workspaceId.value,
      archivedAt: null,
      ...(filter.kind === null ? {} : { kind: filter.kind }),
    };
    const rows = await this.#tx.upstream.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: pagination.offset,
      take: pagination.limit,
      include: { credentials: { where: { isCurrent: true }, select: CREDENTIAL_METADATA_SELECT } },
    });
    const totalItems = await this.#tx.upstream.count({ where });
    const items = rows.map(({ credentials, ...row }) => {
      const current = credentials[0];
      return {
        upstream: UpstreamMapper.toDomain(row),
        credential: current === undefined ? null : CredentialVersionMapper.toDomain(current),
      };
    });
    return { items, totalItems };
  }

  async update(upstream: Upstream): Promise<void> {
    const result = await this.#tx.upstream.updateMany({
      where: { id: upstream.id.value, workspaceId: upstream.workspaceId.value },
      data: {
        baseUrl: upstream.baseUrl?.value ?? null,
        transport: upstream.transport,
        status: upstream.status,
        authType: upstream.authType,
        authHeaderName: upstream.authHeaderName?.value ?? null,
        updatedBy: upstream.updatedBy?.value ?? null,
        updatedAt: upstream.updatedAt,
        archivedAt: upstream.archivedAt,
        version: upstream.version,
      },
    });
    if (result.count !== 1) {
      throw new Error("The upstream to update was not found.");
    }
  }

  async markSyncResult(
    workspaceId: WorkspaceId,
    id: UpstreamId,
    result: UpstreamSyncResult,
  ): Promise<void> {
    const isSynced = result.outcome === "synced";
    const reached = isSynced ? UpstreamStatuses.ACTIVE : UpstreamStatuses.UNREACHABLE;
    const syncedAt = isSynced ? result.syncedAt : null;
    const failure = isSynced ? null : result.failure;
    const updated = await this.#tx.$executeRaw`
      UPDATE upstreams
      SET status = CASE WHEN status = ${UpstreamStatuses.DISABLED} THEN status ELSE ${reached} END,
          last_synced_at = COALESCE(${syncedAt}::timestamptz, last_synced_at),
          last_error = ${failure}
      WHERE id = ${id.value}::uuid AND workspace_id = ${workspaceId.value}::uuid`;
    if (updated !== 1) {
      throw new Error("The upstream to update was not found.");
    }
  }
}
