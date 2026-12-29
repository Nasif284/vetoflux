import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IToolFingerprintRepository,
  IToolFingerprintsPage,
  IToolHashes,
} from "../../application/ports/repositories/tool-fingerprint.repository.port.ts";
import type { ToolFingerprint } from "../../domain/entities/tool-fingerprint.entity.ts";
import { ToolFingerprintStatuses } from "../../domain/enums/tool-fingerprint-status.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { FingerprintHashes } from "../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolFingerprintId } from "../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../../domain/value-objects/tool-id.value-object.ts";
import type { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";
import { ToolFingerprintMapper } from "./mappers/tool-fingerprint.mapper.ts";

function hexOf({ description, schema }: FingerprintHashes) {
  return {
    description: Buffer.from(description).toString("hex"),
    schema: Buffer.from(schema).toString("hex"),
  };
}

export class PrismaToolFingerprintRepository implements IToolFingerprintRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findByHashes(
    workspaceId: WorkspaceId,
    wanted: readonly IToolHashes[],
  ): Promise<ToolFingerprint[]> {
    if (wanted.length === 0) {
      return [];
    }
    const pairs = wanted.map(({ toolId, hashes }) => ({ toolId: toolId.value, ...hexOf(hashes) }));
    const found = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT f.id::text AS id
      FROM json_to_recordset(${JSON.stringify(pairs)}::json)
        AS w("toolId" uuid, description text, schema text)
      JOIN tool_fingerprints f ON f.tool_id = w."toolId"
        AND f.description_hash = decode(w.description, 'hex')
        AND f.schema_hash = decode(w.schema, 'hex')
      WHERE f.workspace_id = ${workspaceId.value}::uuid`;
    const rows = await this.#tx.toolFingerprint.findMany({
      where: { workspaceId: workspaceId.value, id: { in: found.map(({ id }) => id) } },
    });
    return rows.map((row) => ToolFingerprintMapper.toDomain(row));
  }

  countForUpstream(workspaceId: WorkspaceId, upstreamId: UpstreamId): Promise<number> {
    return this.#tx.toolFingerprint.count({
      where: { workspaceId: workspaceId.value, tool: { upstreamId: upstreamId.value } },
    });
  }

  async findById(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    id: ToolFingerprintId,
  ): Promise<ToolFingerprint | null> {
    const row = await this.#tx.toolFingerprint.findFirst({
      where: { id: id.value, toolId: toolId.value, workspaceId: workspaceId.value },
    });
    return row === null ? null : ToolFingerprintMapper.toDomain(row);
  }

  async findForUpdate(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    id: ToolFingerprintId,
  ): Promise<ToolFingerprint | null> {
    // Row-level security locks only a pending row; a reviewed one is final, so a plain read is enough.
    await this.#tx.$queryRaw`
      SELECT id::text AS id FROM tool_fingerprints
      WHERE id = ${id.value}::uuid AND tool_id = ${toolId.value}::uuid
        AND workspace_id = ${workspaceId.value}::uuid
      FOR UPDATE`;
    return this.findById(workspaceId, toolId, id);
  }

  async listByTool(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    pagination: Pagination,
  ): Promise<IToolFingerprintsPage> {
    const where = { workspaceId: workspaceId.value, toolId: toolId.value };
    const rows = await this.#tx.toolFingerprint.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: pagination.offset,
      take: pagination.limit,
    });
    const totalItems = await this.#tx.toolFingerprint.count({ where });
    return { items: rows.map((row) => ToolFingerprintMapper.toDomain(row)), totalItems };
  }

  async insert(workspaceId: WorkspaceId, fingerprints: readonly ToolFingerprint[]): Promise<void> {
    if (fingerprints.length === 0) {
      return;
    }
    const rows = fingerprints.map((fingerprint) => ({
      id: fingerprint.id.value,
      toolId: fingerprint.toolId.value,
      ...hexOf(fingerprint.hashes),
      definition: fingerprint.definition.toJSON(),
      status: fingerprint.status,
      createdAt: fingerprint.createdAt,
    }));
    await this.#tx.$executeRaw`
      INSERT INTO tool_fingerprints (id, workspace_id, tool_id, description_hash, schema_hash,
                                     definition, status, created_at)
      SELECT r.id, ${workspaceId.value}::uuid, r."toolId", decode(r.description, 'hex'),
             decode(r.schema, 'hex'), r.definition, r.status, r."createdAt"
      FROM json_to_recordset(${JSON.stringify(rows)}::json)
        AS r(id uuid, "toolId" uuid, description text, schema text, definition jsonb,
             status text, "createdAt" timestamptz)`;
  }

  async markReviewed(workspaceId: WorkspaceId, fingerprint: ToolFingerprint): Promise<void> {
    const { status, reviewedBy, reviewedAt } = fingerprint;
    if (
      status === ToolFingerprintStatuses.PENDING_REVIEW ||
      reviewedBy === null ||
      reviewedAt === null
    ) {
      throw new Error("The fingerprint to save has no review.");
    }
    const result = await this.#tx.toolFingerprint.updateMany({
      where: {
        id: fingerprint.id.value,
        toolId: fingerprint.toolId.value,
        workspaceId: workspaceId.value,
        // Security: only a pending review can be decided, so a second reviewer never overwrites.
        status: ToolFingerprintStatuses.PENDING_REVIEW,
      },
      data: { status, reviewedBy: reviewedBy.value, reviewedAt },
    });
    if (result.count !== 1) {
      throw UpstreamsErrors.fingerprintAlreadyReviewed();
    }
  }
}
