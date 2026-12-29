import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import type { IAgentSettingsPatch } from "../../domain/entities/agent.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentDescription } from "../../domain/value-objects/agent-description.value-object.ts";
import type { IAgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IUpdateAgent,
  IUpdateAgentInput,
  UpdateAgentResult,
} from "../ports/use-cases/update-agent.use-case.port.ts";
import { agentLimitsPatch } from "./agent-limits-patch.ts";
import { toAgentSummary } from "../mappers/agent-summary.mapper.ts";
import { checkedAgentId } from "./checked-agent-id.ts";

export class UpdateAgentUseCase implements IUpdateAgent {
  readonly #transaction: IAgentsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IAgentsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IUpdateAgentInput): Promise<UpdateAgentResult> {
    const agentId = checkedAgentId(input.agentId);
    const patch: IAgentSettingsPatch = {
      ...(input.description === undefined
        ? {}
        : { description: AgentDescription.create(input.description) }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
      ...(input.status === undefined ? {} : { status: input.status }),
      limits: agentLimitsPatch(input),
    };
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const agent = await repositories.agents.findForUpdate(workspaceId, agentId);
      if (agent === null) {
        throw AgentsErrors.agentNotFound();
      }
      const now = this.#clock.now();
      const { changedFields } = agent.changeSettings(patch, input.version, userId, now);
      if (changedFields.length === 0) {
        return toAgentSummary(agent);
      }
      await repositories.agents.update(agent);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.AGENT_CHANGED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.AGENT_UPDATED,
        entityType: ConfigChangeEntityTypes.AGENT,
        entityId: agent.id.value,
        entityNameAtEvent: agent.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields,
        summary: "Agent updated.",
        occurredAt: now,
        configVersion,
      });
      return toAgentSummary(agent);
    });
  }
}
