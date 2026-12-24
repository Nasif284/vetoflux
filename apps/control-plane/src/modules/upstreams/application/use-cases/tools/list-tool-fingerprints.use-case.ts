import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import type { Tool } from "../../../domain/entities/tool.entity.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { ToolsTransaction } from "../../ports/services/tools-transaction.port.ts";
import type {
  ListToolFingerprints,
  ListToolFingerprintsInput,
  ListToolFingerprintsResult,
  ToolFingerprintSummary,
} from "../../ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import { checkedToolId } from "./checked-tool-ids.ts";

// Each definition can be 64 KB, so a page holds fewer rows than other lists.
const MAX_LIMIT = 20;

function checkedLimit(limit: number | undefined): number {
  const checked = limit ?? MAX_LIMIT;
  if (!Number.isInteger(checked) || checked < 1 || checked > MAX_LIMIT) {
    throw UpstreamsErrors.fingerprintLimitOutOfRange();
  }
  return checked;
}

function toSummary(fingerprint: ToolFingerprint, tool: Tool): ToolFingerprintSummary {
  return {
    id: fingerprint.id.value,
    toolId: fingerprint.toolId.value,
    descriptionHash: fingerprint.hashes.description,
    schemaHash: fingerprint.hashes.schema,
    definition: fingerprint.definition.toJSON(),
    status: fingerprint.status,
    reviewedBy: fingerprint.reviewedBy?.value ?? null,
    reviewedAt: fingerprint.reviewedAt,
    createdAt: fingerprint.createdAt,
    isCurrent: fingerprint.id.equals(tool.currentFingerprintId),
    isApproved:
      tool.approvedFingerprintId !== null && fingerprint.id.equals(tool.approvedFingerprintId),
  };
}

export class ListToolFingerprintsUseCase implements ListToolFingerprints {
  readonly #transaction: ToolsTransaction;

  constructor(deps: { transaction: ToolsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListToolFingerprintsInput): Promise<ListToolFingerprintsResult> {
    const toolId = checkedToolId(input.toolId);
    const pagination = Pagination.create(input.page, checkedLimit(input.limit));
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const tool = await repositories.tools.findById(workspaceId, toolId);
      if (tool === null || tool.isArchived()) {
        throw UpstreamsErrors.toolNotFound();
      }
      const { items, totalItems } = await repositories.fingerprints.listByTool(
        workspaceId,
        toolId,
        pagination,
      );
      return {
        items: items.map((fingerprint) => toSummary(fingerprint, tool)),
        ...pagination.pageInfo(totalItems),
      };
    });
  }
}
