import { ErrorRules } from "@vetoflux/errors";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { AgentGrant } from "../../domain/entities/agent-grant.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { GrantableUpstreamKinds } from "../../domain/enums/grantable-upstream-kind.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { IAgentGrantRepository } from "../ports/repositories/agent-grant.repository.port.ts";
import type { IGrantableToolRepository } from "../ports/repositories/grantable-tool.repository.port.ts";
import type { IAgentsTransaction } from "../ports/services/agents-transaction.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  ISetAgentGrant,
  ISetAgentGrantInput,
  SetAgentGrantResult,
} from "../ports/use-cases/set-agent-grant.use-case.port.ts";
import { checkedAgentId } from "./checked-agent-id.ts";
import { checkedUpstreamId } from "./checked-upstream-id.ts";
import { toGrantSummary } from "../mappers/grant-summary.mapper.ts";

const MAX_GRANTS = 2_000;
const MAX_LISTED_TOOL_NAMES = 10_000;

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function changedFieldsOf(before: AgentGrant, after: AgentGrant): string[] {
  const changed: string[] = [];
  if (before.toolScope !== after.toolScope) changed.push("toolScope");
  if (!sameList(before.allowedToolNames.values, after.allowedToolNames.values)) {
    changed.push("allowedToolNames");
  }
  if (!sameList(before.allowedModels, after.allowedModels)) changed.push("allowedModels");
  if (before.maxOutputTokens !== after.maxOutputTokens) changed.push("maxOutputTokens");
  return changed;
}

async function requireKnownTools(
  tools: IGrantableToolRepository,
  grant: AgentGrant,
): Promise<void> {
  if (grant.allowedToolNames.isEmpty()) {
    return;
  }
  const missing = await tools.missingNames(grant.upstreamId, grant.allowedToolNames.values);
  if (missing.length > 0) {
    throw AgentsErrors.grantInvalid("allowedToolNames", ErrorRules.UNKNOWN_TOOL);
  }
}

// Security: grants without a limit would make a bundle too large to publish, revocations included.
async function requireWithinLimits(
  grants: IAgentGrantRepository,
  previous: AgentGrant | null,
  stored: AgentGrant,
): Promise<void> {
  const addedNames =
    stored.allowedToolNames.values.length - (previous?.allowedToolNames.values.length ?? 0);
  if (previous !== null && addedNames <= 0) {
    return;
  }
  const usage = await grants.usageIn(stored.workspaceId);
  if (previous === null && usage.grants > MAX_GRANTS) {
    throw AgentsErrors.grantLimitReached();
  }
  if (addedNames > 0 && usage.toolNames > MAX_LISTED_TOOL_NAMES) {
    throw AgentsErrors.grantedToolNameLimitReached();
  }
}

export class SetAgentGrantUseCase implements ISetAgentGrant {
  readonly #transaction: IAgentsTransaction;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;

  constructor(deps: { transaction: IAgentsTransaction; ids: IIdGenerator; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: ISetAgentGrantInput): Promise<SetAgentGrantResult> {
    const agentId = checkedAgentId(input.agentId);
    const upstreamId = checkedUpstreamId(input.upstreamId, AgentsErrors.upstreamNotFound);
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // Security: locked first, so the upstream cannot be archived before this grant commits.
      const upstream = await repositories.upstreams.lockForGrant(workspaceId, upstreamId);
      if (upstream === null) {
        throw AgentsErrors.upstreamNotFound();
      }
      // Security: locked too, so ArchiveAgent cannot commit between this check and the grant.
      const agent = await repositories.agents.findForUpdate(workspaceId, agentId);
      if (agent === null) {
        throw AgentsErrors.agentNotFound();
      }
      if (agent.isArchived()) {
        throw AgentsErrors.agentArchived();
      }
      const previous = await repositories.grants.findFor(agentId, upstreamId);
      const now = this.#clock.now();
      const requested = AgentGrant.set({
        id: previous?.id ?? this.#ids.newId(),
        workspaceId,
        agentId,
        upstreamId,
        upstreamKind: upstream.kind,
        toolScope: input.toolScope,
        allowedToolNames: input.allowedToolNames ?? [],
        allowedModels: input.allowedModels ?? [],
        maxOutputTokens: input.maxOutputTokens ?? null,
        actor: userId,
        now,
      });
      // Security: mcp_local tools are never synced; a refusal would push admins to the wider all scope.
      if (upstream.kind !== GrantableUpstreamKinds.MCP_LOCAL) {
        await requireKnownTools(repositories.tools, requested);
      }
      const changedFields = previous === null ? [] : changedFieldsOf(previous, requested);
      if (previous !== null && changedFields.length === 0) {
        return toGrantSummary(previous, upstream.name);
      }
      const stored = await repositories.grants.upsert(requested);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.AGENT_CHANGED,
      );
      // The request locks the workspace row, so two grants at once cannot both pass the limit.
      await requireWithinLimits(repositories.grants, previous, stored);
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.GRANT_SET,
        entityType: ConfigChangeEntityTypes.AGENT_GRANT,
        entityId: stored.id,
        entityNameAtEvent: agent.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields,
        summary: "Agent grant set.",
        occurredAt: now,
        configVersion,
      });
      return toGrantSummary(stored, upstream.name);
    });
  }
}
