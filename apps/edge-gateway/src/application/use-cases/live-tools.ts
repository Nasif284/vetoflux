import type { ToolRules } from "../../domain/services/tool-rules.ts";
import type { ICheckedToolKey, ICheckedTools } from "../ports/services/checked-tools.port.ts";
import type { IToolChangeReporter } from "../ports/services/tool-change-reporter.port.ts";
import type { IListedTool, IToolFingerprinter } from "../ports/services/tool-fingerprinter.port.ts";
import type { IAuthorizedAgent } from "../ports/use-cases/authorize-agent.use-case.port.ts";
import { sessionOwnerOf } from "./agent-session.ts";
import { ToolStatuses } from "../../domain/enums/tool-status.enum.ts";

export interface ILiveToolsDeps {
  readonly fingerprinter: IToolFingerprinter;
  readonly checkedTools: ICheckedTools;
  readonly changeReporter: IToolChangeReporter;
  readonly rules: ToolRules;
}

/** Reads what an upstream lists, and remembers and reports what differs from the config. */
export class LiveTools {
  readonly #fingerprinter: IToolFingerprinter;
  readonly #checkedTools: ICheckedTools;
  readonly #changeReporter: IToolChangeReporter;
  readonly #rules: ToolRules;

  constructor(deps: ILiveToolsDeps) {
    this.#fingerprinter = deps.fingerprinter;
    this.#checkedTools = deps.checkedTools;
    this.#changeReporter = deps.changeReporter;
    this.#rules = deps.rules;
  }

  /** `listedAt` is the time before the upstream was asked. */
  record(access: IAuthorizedAgent, rawTools: readonly unknown[], listedAt: Date): IListedTool[] {
    const listed = this.#readPage(rawTools);
    for (const { name, hashes } of listed) {
      const tool = access.upstream.tool(name);
      // Security: unknown names are not kept, so an upstream cannot push other checks out.
      if (tool === null) {
        continue;
      }
      this.#checkedTools.save(checkedToolKeyOf(access, name), { hashes, checkedAt: listedAt });
      const isApproved = tool.status === ToolStatuses.ACTIVE && tool.approved !== null;
      if (isApproved && !this.#rules.isUnchanged(tool, hashes)) {
        this.#changeReporter.report({
          workspaceId: access.config.workspaceId.value,
          upstreamId: access.upstream.id,
          toolId: tool.id,
          configVersion: access.config.version.toString(),
        });
      }
    }
    return listed;
  }

  #readPage(rawTools: readonly unknown[]): IListedTool[] {
    const byName = new Map<string, IListedTool>();
    for (const raw of rawTools) {
      const tool = this.#fingerprinter.fingerprint(raw);
      if (tool !== null) {
        // Security: with two tools of one name, nobody knows which one a call would run.
        byName.set(tool.name, byName.has(tool.name) ? { ...tool, hashes: null } : tool);
      }
    }
    return [...byName.values()];
  }
}

export function checkedToolKeyOf(access: IAuthorizedAgent, toolName: string): ICheckedToolKey {
  const { workspaceId, upstreamId, baseUrl } = sessionOwnerOf(access);
  return { workspaceId, upstreamId, baseUrl, toolName };
}
