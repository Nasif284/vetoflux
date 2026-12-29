import { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { AgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type {
  ListAgents,
  ListAgentsInput,
  ListAgentsResult,
} from "../ports/use-cases/list-agents.use-case.port.ts";
import { toAgentSummary } from "../mappers/agent-summary.mapper.ts";

export class ListAgentsUseCase implements ListAgents {
  readonly #transaction: AgentsTransaction;

  constructor(deps: { transaction: AgentsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListAgentsInput): Promise<ListAgentsResult> {
    const pagination = Pagination.create(input.page, input.limit);

    const { workspaceId, userId } = input;
    const { items, totalItems } = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      (repositories) =>
        repositories.agents.list(workspaceId, { status: input.status ?? null }, pagination),
    );
    return { items: items.map(toAgentSummary), ...pagination.pageInfo(totalItems) };
  }
}
