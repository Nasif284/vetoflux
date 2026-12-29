import { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { AgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type {
  ListAgentKeys,
  ListAgentKeysInput,
  ListAgentKeysResult,
} from "../ports/use-cases/list-agent-keys.use-case.port.ts";
import { toAgentKeySummary } from "../mappers/agent-key-summary.mapper.ts";
import { checkedAgentId } from "./checked-agent-id.ts";

export class ListAgentKeysUseCase implements ListAgentKeys {
  readonly #transaction: AgentsTransaction;
  readonly #clock: Clock;

  constructor(deps: { transaction: AgentsTransaction; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: ListAgentKeysInput): Promise<ListAgentKeysResult> {
    const pagination = Pagination.create(input.page, input.limit);
    const agentId = checkedAgentId(input.agentId);
    const { workspaceId, userId } = input;

    const { items, totalItems } = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      async (repositories) => {
        const agent = await repositories.agents.findById(workspaceId, agentId);
        if (agent === null) {
          throw AgentsErrors.agentNotFound();
        }
        return repositories.keys.listByAgent(agentId, pagination);
      },
    );
    const now = this.#clock.now();
    return {
      items: items.map((listed) => toAgentKeySummary(listed, now)),
      ...pagination.pageInfo(totalItems),
    };
  }
}
