import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { KeyRevokeReasons } from "../../domain/enums/key-revoke-reason.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { IAgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IArchiveAgent,
  IArchiveAgentInput,
  ArchiveAgentResult,
} from "../ports/use-cases/archive-agent.use-case.port.ts";
import { toAgentSummary } from "../mappers/agent-summary.mapper.ts";
import { checkedAgentId } from "./checked-agent-id.ts";

export class ArchiveAgentUseCase implements IArchiveAgent {
  readonly #transaction: IAgentsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IAgentsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IArchiveAgentInput): Promise<ArchiveAgentResult> {
    const agentId = checkedAgentId(input.agentId);
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // Security: the row lock comes first, so no key can be issued between archive and revokes.
      const agent = await repositories.agents.findForUpdate(workspaceId, agentId);
      if (agent === null) {
        throw AgentsErrors.agentNotFound();
      }
      const now = this.#clock.now();
      agent.archive(now, userId);
      await repositories.agents.update(agent);
      const activeKeys = await repositories.keys.listActiveByAgent(agentId, now);
      for (const activeKey of activeKeys) {
        activeKey.revoke(userId, KeyRevokeReasons.OTHER, now);
        await repositories.keys.markRevoked(activeKey);
      }
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.AGENT_CHANGED,
      );
      const common = {
        workspaceId,
        entityNameAtEvent: agent.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        occurredAt: now,
        configVersion,
      };
      await repositories.configChanges.record({
        ...common,
        eventType: ConfigChangeEventTypes.AGENT_ARCHIVED,
        entityType: ConfigChangeEntityTypes.AGENT,
        entityId: agent.id.value,
        summary: "Agent archived.",
      });
      for (const revokedKey of activeKeys) {
        await repositories.configChanges.record({
          ...common,
          eventType: ConfigChangeEventTypes.KEY_REVOKED,
          entityType: ConfigChangeEntityTypes.AGENT_KEY,
          entityId: revokedKey.id.value,
          summary: "Agent key revoked.",
        });
      }
      return toAgentSummary(agent);
    });
  }
}
