import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IToolRepository,
  IToolsFilter,
  IToolsPage,
  IToolWithHashes,
} from "../../application/ports/repositories/tool.repository.port.ts";
import type { Tool } from "../../domain/entities/tool.entity.ts";
import { ToolStatuses } from "../../domain/enums/tool-status.enum.ts";
import type { ToolId } from "../../domain/value-objects/tool-id.value-object.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import {
  FINGERPRINT_HASHES_SELECT,
  ToolFingerprintMapper,
} from "./mappers/tool-fingerprint.mapper.ts";
import { ToolMapper } from "./mappers/tool.mapper.ts";

export class PrismaToolRepository implements IToolRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async listForUpstreamForUpdate(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
    archivedNames: readonly string[],
  ): Promise<IToolWithHashes[]> {
    // Prisma has no FOR UPDATE, so lock, then read. One order for all, so two callers cannot deadlock.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM tools
      WHERE workspace_id = ${workspaceId.value}::uuid AND upstream_id = ${upstreamId.value}::uuid
        AND (archived_at IS NULL OR name = ANY(${[...archivedNames]}::text[]))
      ORDER BY id
      FOR UPDATE`;
    const rows = await this.#tx.tool.findMany({
      where: { workspaceId: workspaceId.value, id: { in: locked.map(({ id }) => id) } },
      orderBy: { id: "asc" },
      include: {
        currentFingerprint: { select: FINGERPRINT_HASHES_SELECT },
        approvedFingerprint: { select: FINGERPRINT_HASHES_SELECT },
      },
    });
    return rows.map(({ currentFingerprint, approvedFingerprint, ...row }) => ({
      tool: ToolMapper.toDomain(row),
      current: ToolFingerprintMapper.toHashes(currentFingerprint),
      approved:
        approvedFingerprint === null ? null : ToolFingerprintMapper.toHashes(approvedFingerprint),
    }));
  }

  countLive(workspaceId: WorkspaceId): Promise<number> {
    return this.#tx.tool.count({ where: { workspaceId: workspaceId.value, archivedAt: null } });
  }

  async insert(workspaceId: WorkspaceId, tools: readonly Tool[]): Promise<void> {
    await this.#tx.tool.createMany({
      data: tools.map((tool) => ({
        id: tool.id.value,
        workspaceId: workspaceId.value,
        upstreamId: tool.upstreamId.value,
        name: tool.name.value,
        firstSeenAt: tool.firstSeenAt,
        createdAt: tool.createdAt,
        ...changeableColumns(tool),
      })),
    });
  }

  async update(workspaceId: WorkspaceId, tools: readonly Tool[]): Promise<void> {
    if (tools.length === 0) {
      return;
    }
    const rows = tools.map((tool) => ({ id: tool.id.value, ...changeableColumns(tool) }));
    // Raw, because Prisma has no update of many rows with different values.
    const updated = await this.#tx.$executeRaw`
      UPDATE tools SET
        title = r.title,
        current_fingerprint_id = r."currentFingerprintId",
        approved_fingerprint_id = r."approvedFingerprintId",
        status = r.status,
        reads_private = r."readsPrivate",
        reads_untrusted = r."readsUntrusted",
        sends_external = r."sendsExternal",
        writes_data = r."writesData",
        can_receive_pii = r."canReceivePii",
        label_source = r."labelSource",
        last_seen_at = r."lastSeenAt",
        archived_at = r."archivedAt",
        updated_at = r."updatedAt",
        version = r.version
      FROM json_to_recordset(${JSON.stringify(rows)}::json) AS r(
        id uuid, title text, "currentFingerprintId" uuid, "approvedFingerprintId" uuid,
        status text, "readsPrivate" boolean, "readsUntrusted" boolean, "sendsExternal" boolean,
        "writesData" boolean, "canReceivePii" boolean, "labelSource" text,
        "lastSeenAt" timestamptz, "archivedAt" timestamptz, "updatedAt" timestamptz,
        version integer)
      WHERE tools.id = r.id AND tools.workspace_id = ${workspaceId.value}::uuid`;
    if (updated !== tools.length) {
      throw new Error("A tool to update was not found.");
    }
  }

  async clearApprovals(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
    now: Date,
  ): Promise<number> {
    return this.#tx.$executeRaw`
      UPDATE tools SET
        approved_fingerprint_id = NULL,
        status = CASE status WHEN ${ToolStatuses.ACTIVE} THEN ${ToolStatuses.HELD} ELSE status END,
        updated_at = ${now}::timestamptz,
        version = version + 1
      WHERE workspace_id = ${workspaceId.value}::uuid AND upstream_id = ${upstreamId.value}::uuid
        AND approved_fingerprint_id IS NOT NULL`;
  }

  async markSeen(workspaceId: WorkspaceId, ids: readonly ToolId[], seenAt: Date): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    const idValues = ids.map((id) => id.value);
    // Raw, because Prisma would also move updated_at.
    const updated = await this.#tx.$executeRaw`
      UPDATE tools SET last_seen_at = ${seenAt}::timestamptz
      WHERE workspace_id = ${workspaceId.value}::uuid AND id = ANY(${idValues}::uuid[])`;
    if (updated !== ids.length) {
      throw new Error("A tool to mark as seen was not found.");
    }
  }

  async findById(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null> {
    const row = await this.#tx.tool.findFirst({
      where: { id: id.value, workspaceId: workspaceId.value },
    });
    return row === null ? null : ToolMapper.toDomain(row);
  }

  async findForUpdate(workspaceId: WorkspaceId, id: ToolId): Promise<Tool | null> {
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM tools
      WHERE id = ${id.value}::uuid AND workspace_id = ${workspaceId.value}::uuid
      FOR UPDATE`;
    if (locked.length === 0) {
      return null;
    }
    return this.findById(workspaceId, id);
  }

  async list(
    workspaceId: WorkspaceId,
    filter: IToolsFilter,
    pagination: Pagination,
  ): Promise<IToolsPage> {
    const where: Prisma.ToolWhereInput = {
      workspaceId: workspaceId.value,
      archivedAt: null,
      ...(filter.upstreamId === null ? {} : { upstreamId: filter.upstreamId.value }),
      ...(filter.status === null ? {} : { status: filter.status }),
    };
    const rows = await this.#tx.tool.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: pagination.offset,
      take: pagination.limit,
    });
    const totalItems = await this.#tx.tool.count({ where });
    return { items: rows.map((row) => ToolMapper.toDomain(row)), totalItems };
  }
}

function changeableColumns(tool: Tool) {
  return {
    title: tool.title,
    currentFingerprintId: tool.currentFingerprintId.value,
    approvedFingerprintId: tool.approvedFingerprintId?.value ?? null,
    status: tool.status,
    readsPrivate: tool.labels.readsPrivate,
    readsUntrusted: tool.labels.readsUntrusted,
    sendsExternal: tool.labels.sendsExternal,
    writesData: tool.labels.writesData,
    canReceivePii: tool.labels.canReceivePii,
    labelSource: tool.labelSource,
    lastSeenAt: tool.lastSeenAt,
    archivedAt: tool.archivedAt,
    updatedAt: tool.updatedAt,
    version: tool.version,
  };
}
