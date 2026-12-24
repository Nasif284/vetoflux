import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  ToolRepository,
  ToolsFilter,
  ToolsPage,
  ToolWithHashes,
} from "../../application/ports/repositories/tool.repository.port.ts";
import type { Tool } from "../../domain/entities/tool.entity.ts";
import type { ToolId } from "../../domain/value-objects/tool-id.value-object.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import {
  FINGERPRINT_HASHES_SELECT,
  ToolFingerprintMapper,
} from "./mappers/tool-fingerprint.mapper.ts";
import { ToolMapper } from "./mappers/tool.mapper.ts";

export class PrismaToolRepository implements ToolRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async listForUpstreamForUpdate(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
  ): Promise<ToolWithHashes[]> {
    // Prisma has no FOR UPDATE, so lock, then read. One order for all, so two callers cannot deadlock.
    await this.#tx.$queryRaw`
      SELECT id::text AS id FROM tools
      WHERE workspace_id = ${workspaceId.value}::uuid AND upstream_id = ${upstreamId.value}::uuid
      ORDER BY id
      FOR UPDATE`;
    const rows = await this.#tx.tool.findMany({
      where: { workspaceId: workspaceId.value, upstreamId: upstreamId.value },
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

  async insert(workspaceId: WorkspaceId, tool: Tool): Promise<void> {
    await this.#tx.tool.createMany({
      data: {
        id: tool.id.value,
        workspaceId: workspaceId.value,
        upstreamId: tool.upstreamId.value,
        name: tool.name.value,
        firstSeenAt: tool.firstSeenAt,
        createdAt: tool.createdAt,
        ...changeableColumns(tool),
      },
    });
  }

  async update(workspaceId: WorkspaceId, tool: Tool): Promise<void> {
    const result = await this.#tx.tool.updateMany({
      where: { id: tool.id.value, workspaceId: workspaceId.value },
      data: changeableColumns(tool),
    });
    if (result.count !== 1) {
      throw new Error("The tool to update was not found.");
    }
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
    filter: ToolsFilter,
    pagination: Pagination,
  ): Promise<ToolsPage> {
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
