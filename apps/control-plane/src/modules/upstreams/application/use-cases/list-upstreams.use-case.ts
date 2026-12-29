import { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type {
  ListUpstreams,
  ListUpstreamsInput,
  ListUpstreamsResult,
} from "../ports/use-cases/list-upstreams.use-case.port.ts";
import { toUpstreamSummary } from "../mappers/upstream-summary.mapper.ts";

export class ListUpstreamsUseCase implements ListUpstreams {
  readonly #transaction: UpstreamsTransaction;

  constructor(deps: { transaction: UpstreamsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListUpstreamsInput): Promise<ListUpstreamsResult> {
    const pagination = Pagination.create(input.page, input.limit);

    const { workspaceId, userId } = input;
    const { items, totalItems } = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      (repositories) =>
        repositories.upstreams.list(workspaceId, { kind: input.kind ?? null }, pagination),
    );
    return {
      items: items.map(({ upstream, credential }) => toUpstreamSummary(upstream, credential)),
      ...pagination.pageInfo(totalItems),
    };
  }
}
