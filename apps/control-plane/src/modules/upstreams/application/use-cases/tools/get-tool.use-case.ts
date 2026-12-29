import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { ToolsTransaction } from "../../ports/services/tools-transaction.port.ts";
import type {
  GetTool,
  GetToolInput,
  GetToolResult,
} from "../../ports/use-cases/tools/get-tool.use-case.port.ts";
import { checkedToolId } from "./checked-tool-ids.ts";
import { toToolSummary } from "../../mappers/tool-summary.mapper.ts";

export class GetToolUseCase implements GetTool {
  readonly #transaction: ToolsTransaction;

  constructor(deps: { transaction: ToolsTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: GetToolInput): Promise<GetToolResult> {
    const toolId = checkedToolId(input.toolId);
    const { workspaceId, userId } = input;

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const tool = await repositories.tools.findById(workspaceId, toolId);
      if (tool === null || tool.isArchived()) {
        throw UpstreamsErrors.toolNotFound();
      }
      const current = await repositories.fingerprints.findById(
        workspaceId,
        toolId,
        tool.currentFingerprintId,
      );
      if (current === null) {
        throw UpstreamsErrors.fingerprintNotFound();
      }
      return { ...toToolSummary(tool), currentDefinition: current.definition.toJSON() };
    });
  }
}
