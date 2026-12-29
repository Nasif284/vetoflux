import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { AgentKey } from "../../domain/entities/agent-key.entity.ts";
import { AgentKeyModes } from "../../domain/enums/agent-key-mode.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import { KeyFormat } from "../../domain/services/key-format.ts";
import { AgentKeyId } from "../../domain/value-objects/agent-key-id.value-object.ts";
import type { IAgentKeyHasher } from "../ports/services/agent-key-hasher.port.ts";
import type { IAgentKeySecretGenerator } from "../ports/services/agent-key-secret-generator.port.ts";
import type { IAgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  ICreateAgentKey,
  ICreateAgentKeyInput,
  ICreateAgentKeyResult,
} from "../ports/use-cases/create-agent-key.use-case.port.ts";
import { toAgentKeySummary } from "../mappers/agent-key-summary.mapper.ts";
import { checkedAgentId } from "./checked-agent-id.ts";

export class CreateAgentKeyUseCase implements ICreateAgentKey {
  readonly #transaction: IAgentsTransaction;
  readonly #generator: IAgentKeySecretGenerator;
  readonly #hasher: IAgentKeyHasher;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;

  constructor(deps: {
    transaction: IAgentsTransaction;
    generator: IAgentKeySecretGenerator;
    hasher: IAgentKeyHasher;
    ids: IIdGenerator;
    clock: IClock;
  }) {
    this.#transaction = deps.transaction;
    this.#generator = deps.generator;
    this.#hasher = deps.hasher;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: ICreateAgentKeyInput): Promise<ICreateAgentKeyResult> {
    const agentId = checkedAgentId(input.agentId);
    const { workspaceId, userId } = input;
    const mode = input.mode ?? AgentKeyModes.LIVE;
    const expiresAt = input.expiresAt ?? null;
    const now = this.#clock.now();
    AgentKey.assertValidExpiry(expiresAt, now);

    const secret = KeyFormat.compose(mode, this.#generator.random());
    // Security: hashed before the transaction; only the HMAC and the 12-character prefix are stored.
    const hash = this.#hasher.hash(secret);
    const issued = AgentKey.issue({
      id: AgentKeyId.create(this.#ids.newId()),
      workspaceId,
      agentId,
      mode,
      prefix: KeyFormat.prefixOf(secret),
      expiresAt,
      now,
      createdBy: userId,
    });

    const summary = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      async (repositories) => {
        // Security: the agent row lock makes count-then-insert safe against parallel creates.
        const agent = await repositories.agents.findForUpdate(workspaceId, agentId);
        if (agent === null) {
          throw AgentsErrors.agentNotFound();
        }
        agent.assertCanIssueKey(await repositories.keys.countActiveAt(agentId, now));
        await repositories.keys.insert(issued, hash);
        const configVersion = await repositories.configPublications.request(
          ConfigPublicationReasons.KEY_CREATED,
        );
        await repositories.configChanges.record({
          workspaceId,
          eventType: ConfigChangeEventTypes.KEY_CREATED,
          entityType: ConfigChangeEntityTypes.AGENT_KEY,
          entityId: issued.id.value,
          entityNameAtEvent: agent.name.value,
          actorUserId: userId,
          actorIp: input.ip,
          changedFields: [],
          summary: "Agent key created.",
          occurredAt: now,
          configVersion,
        });
        return toAgentKeySummary(issued, now);
      },
    );
    return { ...summary, secret };
  }
}
