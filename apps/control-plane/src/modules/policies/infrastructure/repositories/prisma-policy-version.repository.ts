import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { isUniqueViolationOf } from "../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  INewDraft,
  IPolicyVersionRepository,
  IPolicyVersionsPage,
} from "../../application/ports/repositories/policy-version.repository.port.ts";
import { PolicyVersion } from "../../domain/entities/policy-version.entity.ts";
import { PolicyStatuses } from "../../domain/enums/policy-status.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import type { CompiledPolicy } from "../../domain/value-objects/compiled-policy.value-object.ts";
import type { PolicyVersionId } from "../../domain/value-objects/policy-version-id.value-object.ts";
import { PolicyVersionNo } from "../../domain/value-objects/policy-version-no.value-object.ts";
import { POLICY_VERSION_COLUMNS, PolicyVersionMapper } from "./mappers/policy-version.mapper.ts";

// Two creates at once take the same number, so the loser can hit either index.
const SECOND_DRAFT_INDEXES = [
  "uq_policy_versions__workspace_id__draft",
  "uq_policy_versions__workspace_id__version_no",
];

export class PrismaPolicyVersionRepository implements IPolicyVersionRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async insertDraft({ id, workspaceId, createdBy, now }: INewDraft): Promise<PolicyVersion> {
    try {
      // Security: version goes on from earlier drafts, so an old number cannot publish unseen rules.
      const rows = await this.#tx.$queryRaw<{ versionNo: number; version: number }[]>`
        INSERT INTO policy_versions (id, workspace_id, version_no, status, created_by, created_at,
                                     updated_at, version)
        SELECT ${id.value}::uuid, ${workspaceId.value}::uuid,
               COALESCE(max(v.version_no), 0) + 1, ${PolicyStatuses.DRAFT},
               ${createdBy.value}::uuid, ${now}::timestamptz, ${now}::timestamptz,
               COALESCE(max(v.version), 0) + 1
        FROM policy_versions AS v
        WHERE v.workspace_id = ${workspaceId.value}::uuid
        RETURNING version_no AS "versionNo", version`;
      const [row] = rows;
      if (row === undefined) {
        throw new Error("The inserted policy draft was not returned.");
      }
      const versionNo = PolicyVersionNo.create(row.versionNo);
      return PolicyVersion.startDraft({
        id,
        workspaceId,
        versionNo,
        version: row.version,
        createdBy,
        now,
      });
    } catch (error) {
      if (SECOND_DRAFT_INDEXES.some((index) => isUniqueViolationOf(error, index))) {
        // Security: no `cause`, so the database's message never reaches a log or a response.
        throw PoliciesErrors.draftExists();
      }
      throw error;
    }
  }

  async findById(workspaceId: WorkspaceId, id: PolicyVersionId): Promise<PolicyVersion | null> {
    const row = await this.#tx.policyVersion.findFirst({
      where: { id: id.value, workspaceId: workspaceId.value },
      select: POLICY_VERSION_COLUMNS,
    });
    return row === null ? null : PolicyVersionMapper.toDomain(row);
  }

  async findByNumber(
    workspaceId: WorkspaceId,
    versionNo: PolicyVersionNo,
  ): Promise<PolicyVersion | null> {
    const row = await this.#tx.policyVersion.findFirst({
      where: { workspaceId: workspaceId.value, versionNo: versionNo.value },
      select: POLICY_VERSION_COLUMNS,
    });
    return row === null ? null : PolicyVersionMapper.toDomain(row);
  }

  async findActive(workspaceId: WorkspaceId): Promise<PolicyVersion | null> {
    // One query, so a publish cannot come between reading the pointer and the version.
    const row = await this.#tx.policyVersion.findFirst({
      where: { workspaceId: workspaceId.value, activeIn: { some: { id: workspaceId.value } } },
      select: POLICY_VERSION_COLUMNS,
    });
    return row === null ? null : PolicyVersionMapper.toDomain(row);
  }

  async listPage(workspaceId: WorkspaceId, pagination: Pagination): Promise<IPolicyVersionsPage> {
    const where = { workspaceId: workspaceId.value };
    const rows = await this.#tx.policyVersion.findMany({
      where,
      orderBy: { versionNo: "desc" },
      skip: pagination.offset,
      take: pagination.limit,
      select: POLICY_VERSION_COLUMNS,
    });
    const totalItems = await this.#tx.policyVersion.count({ where });
    return { items: rows.map((row) => PolicyVersionMapper.toDomain(row)), totalItems };
  }

  async findDraft(workspaceId: WorkspaceId): Promise<PolicyVersion | null> {
    const row = await this.#tx.policyVersion.findFirst({
      where: { workspaceId: workspaceId.value, status: PolicyStatuses.DRAFT },
      select: POLICY_VERSION_COLUMNS,
    });
    return row === null ? null : PolicyVersionMapper.toDomain(row);
  }

  async findDraftForUpdate(workspaceId: WorkspaceId): Promise<PolicyVersion | null> {
    // Prisma has no FOR UPDATE, so lock, then read. The lock is held until the transaction ends.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM policy_versions
      WHERE workspace_id = ${workspaceId.value}::uuid AND status = ${PolicyStatuses.DRAFT}
      FOR UPDATE`;
    return locked.length === 0 ? null : this.findDraft(workspaceId);
  }

  async updateDraft(version: PolicyVersion): Promise<void> {
    const result = await this.#tx.policyVersion.updateMany({
      where: {
        id: version.id.value,
        workspaceId: version.workspaceId.value,
        status: PolicyStatuses.DRAFT,
      },
      data: {
        status: version.status,
        basedOnVersionId: version.basedOn?.id.value ?? null,
        updatedAt: version.updatedAt,
        version: version.version,
        ...(version.validatedAt === null
          ? { compiledBundle: null, bundleHash: null, validatedAt: null }
          : {}),
      },
    });
    if (result.count !== 1) {
      throw new Error("The policy draft to update was not found.");
    }
  }

  async saveValidation(version: PolicyVersion, policy: CompiledPolicy): Promise<void> {
    const result = await this.#tx.policyVersion.updateMany({
      where: {
        id: version.id.value,
        workspaceId: version.workspaceId.value,
        status: PolicyStatuses.DRAFT,
        version: version.version,
      },
      data: {
        compiledBundle: Buffer.from(policy.bytes),
        bundleHash: Buffer.from(policy.hash),
        validatedAt: version.validatedAt,
        updatedAt: version.updatedAt,
      },
    });
    if (result.count !== 1) {
      throw new Error("The validated policy draft was not found.");
    }
  }

  async supersedePublished(workspaceId: WorkspaceId): Promise<void> {
    // Only the status: the database refuses every other change of a published version.
    await this.#tx.policyVersion.updateMany({
      where: { workspaceId: workspaceId.value, status: PolicyStatuses.PUBLISHED },
      data: { status: PolicyStatuses.SUPERSEDED },
    });
  }

  async publishDraft(version: PolicyVersion): Promise<void> {
    const result = await this.#tx.policyVersion.updateMany({
      where: {
        id: version.id.value,
        workspaceId: version.workspaceId.value,
        status: PolicyStatuses.DRAFT,
        version: version.version,
        // Security: only rules that S2 compiled can be published.
        compiledBundle: { not: null },
      },
      data: {
        status: version.status,
        changeNote: version.changeNote?.value ?? null,
        publishedBy: version.publishedBy?.value ?? null,
        publishedAt: version.publishedAt,
        updatedAt: version.updatedAt,
      },
    });
    if (result.count !== 1) {
      throw new Error("The policy draft to publish was not found.");
    }
  }
}
