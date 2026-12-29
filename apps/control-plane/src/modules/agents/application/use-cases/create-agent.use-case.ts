import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { Agent } from "../../domain/entities/agent.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { AgentDescription } from "../../domain/value-objects/agent-description.value-object.ts";
import { AgentId } from "../../domain/value-objects/agent-id.value-object.ts";
import { AgentLimits } from "../../domain/value-objects/agent-limits.value-object.ts";
import { AgentName } from "../../domain/value-objects/agent-name.value-object.ts";
import type { IAgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  ICreateAgent,
  ICreateAgentInput,
  CreateAgentResult,
} from "../ports/use-cases/create-agent.use-case.port.ts";
import { agentLimitsPatch } from "./agent-limits-patch.ts";
import { toAgentSummary } from "../mappers/agent-summary.mapper.ts";

export class CreateAgentUseCase implements ICreateAgent {
  readonly #transaction: IAgentsTransaction;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;

  constructor(deps: { transaction: IAgentsTransaction; ids: IIdGenerator; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: ICreateAgentInput): Promise<CreateAgentResult> {
    const { workspaceId, userId } = input;
    const name = AgentName.create(input.name);
    const description = AgentDescription.create(input.description ?? "");
    const limits = AgentLimits.create(agentLimitsPatch(input));
    const now = this.#clock.now();
    const agent = Agent.create({
      id: AgentId.create(this.#ids.newId()),
      workspaceId,
      name,
      description,
      environment: input.environment,
      limits,
      createdBy: userId,
      now,
    });

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      await repositories.agents.insert(agent);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.AGENT_CHANGED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.AGENT_CREATED,
        entityType: ConfigChangeEntityTypes.AGENT,
        entityId: agent.id.value,
        entityNameAtEvent: agent.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Agent created.",
        occurredAt: now,
        configVersion,
      });
      return toAgentSummary(agent);
    });
  }
}
