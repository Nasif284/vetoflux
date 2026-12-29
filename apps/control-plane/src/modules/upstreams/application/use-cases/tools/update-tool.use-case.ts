import { ConfigPublicationReasons } from "../../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import type { IToolSettingsPatch } from "../../../domain/entities/tool.entity.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { IClock } from "../../ports/services/clock.port.ts";
import type { IToolsTransaction } from "../../ports/services/tools-transaction.port.ts";
import type {
  IUpdateTool,
  IUpdateToolInput,
  UpdateToolResult,
} from "../../ports/use-cases/tools/update-tool.use-case.port.ts";
import { checkedToolId } from "./checked-tool-ids.ts";
import { toToolSummary } from "../../mappers/tool-summary.mapper.ts";

export class UpdateToolUseCase implements IUpdateTool {
  readonly #transaction: IToolsTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IToolsTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: IUpdateToolInput): Promise<UpdateToolResult> {
    const toolId = checkedToolId(input.toolId);
    const patch: IToolSettingsPatch = {
      ...(input.labels === undefined ? {} : { labels: input.labels }),
      ...(input.status === undefined ? {} : { status: input.status }),
    };
    const now = this.#clock.now();
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const tool = await repositories.tools.findForUpdate(workspaceId, toolId);
      if (tool === null) {
        throw UpstreamsErrors.toolNotFound();
      }
      const { changedFields } = tool.changeSettings(patch, input.version, now);
      if (changedFields.length === 0) {
        return toToolSummary(tool);
      }
      await repositories.tools.update(workspaceId, [tool]);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.TOOL_CHANGED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.TOOL_UPDATED,
        entityType: ConfigChangeEntityTypes.TOOL,
        entityId: tool.id.value,
        entityNameAtEvent: tool.name.value,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields,
        summary: "Tool updated.",
        occurredAt: now,
        configVersion,
      });
      return toToolSummary(tool);
    });
  }
}
