import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import type { ToolsTransaction } from "../../ports/services/tools-transaction.port.ts";
import type {
  ListTools,
  ListToolsInput,
  ListToolsResult,
} from "../../ports/use-cases/tools/list-tools.use-case.port.ts";
import { toToolSummary } from "../../mappers/tool-summary.mapper.ts";

export class ListToolsUseCase implements ListTools {
  readonly #transaction: ToolsTransaction;

  constructor(deps: { transaction: ToolsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListToolsInput): Promise<ListToolsResult> {
    const pagination = Pagination.create(input.page, input.limit);
    const filter = {
      upstreamId: input.upstreamId === undefined ? null : UpstreamId.create(input.upstreamId),
      status: input.status ?? null,
    };
    const { workspaceId, userId } = input;
    const { items, totalItems } = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      (repositories) => repositories.tools.list(workspaceId, filter, pagination),
    );
    return {
      items: items.map((tool) => toToolSummary(tool)),
      ...pagination.pageInfo(totalItems),
    };
  }
}
