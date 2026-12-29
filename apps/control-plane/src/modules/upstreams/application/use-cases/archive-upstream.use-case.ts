import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { ToolChangeDetectors } from "../../domain/enums/tool-change-detector.enum.ts";
import { ToolChangeTypes } from "../../domain/enums/tool-change-type.enum.ts";
import { ToolStatuses } from "../../domain/enums/tool-status.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IUpstreamsTransaction } from "../ports/services/upstreams-transaction.port.ts";
import type {
  IArchiveUpstream,
  IArchiveUpstreamInput,
  ArchiveUpstreamResult,
} from "../ports/use-cases/archive-upstream.use-case.port.ts";
import { checkedUpstreamId } from "./checked-upstream-id.ts";
import { toUpstreamSummary } from "../mappers/upstream-summary.mapper.ts";

export class ArchiveUpstreamUseCase implements IArchiveUpstream {
  readonly #transaction: IUpstreamsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IUpstreamsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IArchiveUpstreamInput): Promise<ArchiveUpstreamResult> {
    const upstreamId = checkedUpstreamId(input.upstreamId);
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // The row lock comes before the count, so a grant cannot be added in between.
      const upstream = await repositories.upstreams.findForUpdate(workspaceId, upstreamId);
      if (upstream === null) {
        throw UpstreamsErrors.upstreamNotFound();
      }
      const grantCount = await repositories.grants.countFor(upstreamId);
      const now = this.#clock.now();
      upstream.archive(now, grantCount, userId);
      await repositories.upstreams.update(upstream);
      const liveTools = await repositories.tools.listForUpstreamForUpdate(
        workspaceId,
        upstreamId,
        [],
      );
      const tools = liveTools.map(({ tool }) => tool);
      for (const tool of tools) {
        tool.archive(now);
      }
      await repositories.tools.update(workspaceId, tools);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.UPSTREAM_CHANGED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.UPSTREAM_ARCHIVED,
        entityType: ConfigChangeEntityTypes.UPSTREAM,
        entityId: upstream.id.value,
        entityNameAtEvent: upstream.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Upstream archived.",
        occurredAt: now,
        configVersion,
      });
      await repositories.toolChanges.record(
        liveTools.map(({ tool, current }) => ({
          workspaceId,
          changeType: ToolChangeTypes.REMOVED,
          toolId: tool.id,
          toolName: tool.name.value,
          upstreamId,
          upstreamNameAtEvent: upstream.name.value,
          oldHashes: current,
          newHashes: null,
          detectedBy: ToolChangeDetectors.PERSON,
          actorUserId: userId,
          actorIp: input.ip,
          toolHeld: tool.status === ToolStatuses.HELD,
          occurredAt: now,
          configVersion,
        })),
      );
      const credential = await repositories.credentials.currentFor(upstreamId);
      return toUpstreamSummary(upstream, credential);
    });
  }
}
