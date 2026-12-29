import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { IToolsTransaction } from "../../ports/services/tools-transaction.port.ts";
import type {
  IListToolFingerprints,
  IListToolFingerprintsInput,
  IListToolFingerprintsResult,
} from "../../ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import { checkedToolId } from "./checked-tool-ids.ts";
import { toToolFingerprintSummary } from "../../mappers/tool-fingerprint-summary.mapper.ts";

// Each definition can be 64 KB, so a page holds fewer rows than other lists.
const MAX_LIMIT = 20;

function checkedLimit(limit: number | undefined): number {
  const checked = limit ?? MAX_LIMIT;
  if (!Number.isInteger(checked) || checked < 1 || checked > MAX_LIMIT) {
    throw UpstreamsErrors.fingerprintLimitOutOfRange();
  }
  return checked;
}

export class ListToolFingerprintsUseCase implements IListToolFingerprints {
  readonly #transaction: IToolsTransaction;

  constructor(deps: { transaction: IToolsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IListToolFingerprintsInput): Promise<IListToolFingerprintsResult> {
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
        items: items.map((fingerprint) => toToolFingerprintSummary(fingerprint, tool)),
        ...pagination.pageInfo(totalItems),
      };
    });
  }
}
