import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  ToolFingerprintRepository,
  ToolFingerprintsPage,
} from "../../application/ports/repositories/tool-fingerprint.repository.port.ts";
import type { ToolFingerprint } from "../../domain/entities/tool-fingerprint.entity.ts";
import { ToolFingerprintStatuses } from "../../domain/enums/tool-fingerprint-status.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { FingerprintHashes } from "../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolFingerprintId } from "../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import type { ToolId } from "../../domain/value-objects/tool-id.value-object.ts";
import { ToolFingerprintMapper } from "./mappers/tool-fingerprint.mapper.ts";

export class PrismaToolFingerprintRepository implements ToolFingerprintRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async findByHashes(
    workspaceId: WorkspaceId,
    toolId: ToolId,
    hashes: FingerprintHashes,
  ): Promise<ToolFingerprint | null> {
    const row = await this.#tx.toolFingerprint.findFirst({
      where: {
        workspaceId: workspaceId.value,
        toolId: toolId.value,
        descriptionHash: Buffer.from(hashes.description),
        schemaHash: Buffer.from(hashes.schema),
      },
    });
    return row === null ? null : ToolFingerprintMapper.toDomain(row);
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
  ): Promise<ToolFingerprintsPage> {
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

  async insert(workspaceId: WorkspaceId, fingerprint: ToolFingerprint): Promise<void> {
    const { hashes } = fingerprint;
    const definition = JSON.stringify(fingerprint.definition.toJSON());
    await this.#tx.$executeRaw`
      INSERT INTO tool_fingerprints (id, workspace_id, tool_id, description_hash, schema_hash,
                                     definition, status, created_at)
      VALUES (${fingerprint.id.value}::uuid, ${workspaceId.value}::uuid,
              ${fingerprint.toolId.value}::uuid, ${hashes.description}::bytea,
              ${hashes.schema}::bytea, ${definition}::jsonb, ${fingerprint.status},
              ${fingerprint.createdAt}::timestamptz)`;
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
