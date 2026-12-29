import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { IAgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IRemoveAgentGrant,
  IRemoveAgentGrantInput,
} from "../ports/use-cases/remove-agent-grant.use-case.port.ts";
import { checkedAgentId } from "./checked-agent-id.ts";
import { checkedUpstreamId } from "./checked-upstream-id.ts";

export class RemoveAgentGrantUseCase implements IRemoveAgentGrant {
  readonly #transaction: IAgentsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IAgentsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IRemoveAgentGrantInput): Promise<void> {
    const agentId = checkedAgentId(input.agentId);
    const upstreamId = checkedUpstreamId(input.upstreamId, AgentsErrors.grantNotFound);
    const { workspaceId, userId } = input;

    await this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const agent = await repositories.agents.findById(workspaceId, agentId);
      if (agent === null) {
        throw AgentsErrors.agentNotFound();
      }
      if (agent.isArchived()) {
        throw AgentsErrors.agentArchived();
      }
      const removed = await repositories.grants.remove(agentId, upstreamId);
      if (removed === null) {
        throw AgentsErrors.grantNotFound();
      }
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.AGENT_CHANGED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.GRANT_REMOVED,
        entityType: ConfigChangeEntityTypes.AGENT_GRANT,
        entityId: removed.id,
        entityNameAtEvent: agent.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Agent grant removed.",
        occurredAt: this.#clock.now(),
        configVersion,
      });
    });
  }
}
