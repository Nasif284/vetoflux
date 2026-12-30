import type { IGrant } from "../entities/agent.entity.ts";
import type { IApprovedHashes, ITool, Upstream } from "../entities/upstream.entity.ts";
import { ToolScopes } from "../enums/tool-scope.enum.ts";
import { ToolStatuses } from "../enums/tool-status.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

export interface IToolRulesDeps {
  /** Must run in constant time. */
  readonly sameBytes: (a: Uint8Array, b: Uint8Array) => boolean;
}

/** Decides which tools of a granted upstream an agent may see and call. */
export class ToolRules {
  readonly #sameBytes: IToolRulesDeps["sameBytes"];

  constructor(deps: IToolRulesDeps) {
    this.#sameBytes = deps.sameBytes;
  }

  /** Throws UPSTREAM_NOT_GRANTED, TOOL_HELD or TOOL_DISABLED, in that order. */
  checkCallable(grant: IGrant, upstream: Upstream, toolName: string): ITool {
    // Security: before the lookup, so the answer does not tell whether the tool exists.
    if (!isGranted(grant, toolName)) {
      throw EdgeGatewayErrors.upstreamNotGranted();
    }
    const tool = upstream.tool(toolName);
    if (tool?.status === ToolStatuses.DISABLED) {
      throw EdgeGatewayErrors.toolDisabled();
    }
    // Security: written as "is active", so a status added later is held until someone decides.
    if (tool?.status !== ToolStatuses.ACTIVE || tool.approved === null) {
      throw EdgeGatewayErrors.toolHeld();
    }
    return tool;
  }

  /** True for a tool that `checkCallable` accepts and whose live definition is the approved one. */
  isVisible(
    grant: IGrant,
    upstream: Upstream,
    toolName: string,
    live: IApprovedHashes | null,
  ): boolean {
    const tool = upstream.tool(toolName);
    return (
      isGranted(grant, toolName) &&
      tool?.status === ToolStatuses.ACTIVE &&
      this.isUnchanged(tool, live)
    );
  }

  /** False for a tool that was never approved, and when `live` is null. */
  isUnchanged({ approved }: ITool, live: IApprovedHashes | null): boolean {
    if (approved === null || live === null) {
      return false;
    }
    const sameDescription = this.#sameBytes(approved.descriptionHash, live.descriptionHash);
    const sameSchema = this.#sameBytes(approved.schemaHash, live.schemaHash);
    return sameDescription && sameSchema;
  }
}

function isGranted({ toolScope, allowedToolNames }: IGrant, toolName: string): boolean {
  return toolScope === ToolScopes.ALL || allowedToolNames.includes(toolName);
}
