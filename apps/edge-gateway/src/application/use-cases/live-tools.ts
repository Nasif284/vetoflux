import type { Upstream } from "../../domain/entities/upstream.entity.ts";
import type { ToolRules } from "../../domain/services/tool-rules.ts";
import type {
  ICheckedTool,
  ICheckedToolKey,
  ICheckedTools,
} from "../ports/services/checked-tools.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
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
  readonly clock: IClock;
}

/** Reads what an upstream lists, and remembers and reports what differs from the config. */
export class LiveTools {
  readonly #fingerprinter: IToolFingerprinter;
  readonly #checkedTools: ICheckedTools;
  readonly #changeReporter: IToolChangeReporter;
  readonly #rules: ToolRules;
  readonly #clock: IClock;

  constructor(deps: ILiveToolsDeps) {
    this.#fingerprinter = deps.fingerprinter;
    this.#checkedTools = deps.checkedTools;
    this.#changeReporter = deps.changeReporter;
    this.#rules = deps.rules;
    this.#clock = deps.clock;
  }

  /** Returns only tools the config knows; `listedAt` is the time before the upstream was asked. */
  record(access: IAuthorizedAgent, rawTools: readonly unknown[], listedAt: Date): IListedTool[] {
    const listed = this.#readPage(access.upstream, rawTools);
    const changedIds: string[] = [];
    for (const { name, hashes } of listed) {
      const tool = access.upstream.tool(name);
      if (tool === null) {
        continue;
      }
      this.#remember(access, name, { hashes, checkedAt: listedAt });
      const isApproved = tool.status === ToolStatuses.ACTIVE && tool.approved !== null;
      if (isApproved && !this.#rules.isUnchanged(tool, hashes)) {
        changedIds.push(tool.id);
      }
    }
    if (changedIds.length > 0) {
      this.#changeReporter.report({
        workspaceId: access.config.workspaceId.value,
        upstreamId: access.upstream.id,
        toolIds: changedIds,
        configVersion: access.config.version.toString(),
      });
    }
    return listed;
  }

  recordMissing(access: IAuthorizedAgent, toolName: string, listedAt: Date): void {
    this.#remember(access, toolName, { hashes: null, checkedAt: listedAt });
  }

  #remember(access: IAuthorizedAgent, toolName: string, checked: ICheckedTool): void {
    const key = checkedToolKeyOf(access, toolName);
    const known = this.#checkedTools.find(key);
    // Security: a slow list that started earlier must not hide a change seen since.
    const isOutdated =
      known !== null && known.checkedAt > checked.checkedAt && known.checkedAt <= this.#clock.now();
    if (!isOutdated) {
      this.#checkedTools.save(key, checked);
    }
  }

  #readPage(upstream: Upstream, rawTools: readonly unknown[]): IListedTool[] {
    const byName = new Map<string, IListedTool>();
    for (const raw of rawTools) {
      const name = this.#fingerprinter.nameOf(raw);
      // Security: unknown tools are not hashed or kept, so a long list cannot stall the process.
      if (name === null || upstream.tool(name) === null) {
        continue;
      }
      const known = byName.get(name);
      // Security: with two tools of one name, nobody knows which one a call would run.
      const tool = known ? { ...known, hashes: null } : this.#fingerprinter.fingerprint(raw);
      if (tool !== null) {
        byName.set(name, tool);
      }
    }
    return [...byName.values()];
  }
}

export function checkedToolKeyOf(access: IAuthorizedAgent, toolName: string): ICheckedToolKey {
  const { workspaceId, upstreamId, baseUrl } = sessionOwnerOf(access);
  return { workspaceId, upstreamId, baseUrl, toolName };
}
