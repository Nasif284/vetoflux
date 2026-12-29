import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { KeyRevokeReasons } from "../../domain/enums/key-revoke-reason.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { AgentKeyId } from "../../domain/value-objects/agent-key-id.value-object.ts";
import type { IAgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type {
  IRevokeAgentKey,
  IRevokeAgentKeyInput,
  RevokeAgentKeyResult,
} from "../ports/use-cases/revoke-agent-key.use-case.port.ts";
import { toAgentKeySummary } from "../mappers/agent-key-summary.mapper.ts";

// Security: a malformed id answers the same 404 as an unknown one or another workspace's.
function checkedKeyId(raw: string): AgentKeyId {
  try {
    return AgentKeyId.create(raw);
  } catch {
    throw AgentsErrors.keyNotFound();
  }
}

export class RevokeAgentKeyUseCase implements IRevokeAgentKey {
  readonly #transaction: IAgentsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IAgentsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IRevokeAgentKeyInput): Promise<RevokeAgentKeyResult> {
    const keyId = checkedKeyId(input.keyId);
    const { workspaceId, userId } = input;
    const reason = input.reason ?? KeyRevokeReasons.OTHER;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const found = await repositories.keys.findById(workspaceId, keyId);
      if (found === null) {
        throw AgentsErrors.keyNotFound();
      }
      const agent = await repositories.agents.findById(workspaceId, found.agentId);
      if (agent === null) {
        throw AgentsErrors.keyNotFound();
      }
      const now = this.#clock.now();
      found.revoke(userId, reason, now);
      await repositories.keys.markRevoked(found);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.KEY_REVOKED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.KEY_REVOKED,
        entityType: ConfigChangeEntityTypes.AGENT_KEY,
        entityId: found.id.value,
        entityNameAtEvent: agent.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Agent key revoked.",
        occurredAt: now,
        configVersion,
      });
      return toAgentKeySummary(found, now);
    });
  }
}
