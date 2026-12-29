import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { AgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type {
  GetAgent,
  GetAgentInput,
  GetAgentResult,
} from "../ports/use-cases/get-agent.use-case.port.ts";
import { toAgentSummary } from "../mappers/agent-summary.mapper.ts";
import { checkedAgentId } from "./checked-agent-id.ts";
import { toGrantSummary } from "../mappers/grant-summary.mapper.ts";

export class GetAgentUseCase implements GetAgent {
  readonly #transaction: AgentsTransaction;

  constructor(deps: { transaction: AgentsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: GetAgentInput): Promise<GetAgentResult> {
    const agentId = checkedAgentId(input.agentId);
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const agent = await repositories.agents.findById(workspaceId, agentId);
      if (agent === null) {
        throw AgentsErrors.agentNotFound();
      }
      const grants = await repositories.grants.listByAgentWithUpstreamNames(agentId);
      return {
        ...toAgentSummary(agent),
        grants: grants.map(({ grant, upstreamName }) => toGrantSummary(grant, upstreamName)),
      };
    });
  }
}
