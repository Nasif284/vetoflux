import type { Logger } from "@vetoflux/logger";
import type {
  IToolChanges,
  IToolChangeReporter,
} from "../../../application/ports/services/tool-change-reporter.port.ts";

interface ILogToolChangeReporterDeps {
  readonly logger: Logger;
  readonly maxUpstreams: number;
  /** Once this many are named for one config version, further changes stay silent. */
  readonly maxToolsPerUpstream: number;
}

/** Security: remembers per upstream, so one with many tools cannot push out the others. */
export class LogToolChangeReporter implements IToolChangeReporter {
  readonly #deps: ILogToolChangeReporterDeps;
  readonly #namedByUpstream = new Map<string, Set<string>>();

  constructor(deps: ILogToolChangeReporterDeps) {
    this.#deps = deps;
  }

  report({ workspaceId, upstreamId, toolIds, configVersion }: IToolChanges): void {
    const named = this.#namedFor(JSON.stringify([workspaceId, upstreamId, configVersion]));
    const free = this.#deps.maxToolsPerUpstream - named.size;
    const newIds = toolIds.filter((id) => !named.has(id)).slice(0, free);
    if (newIds.length === 0) {
      return;
    }
    newIds.forEach((id) => named.add(id));
    this.#deps.logger.warn(
      {
        workspace_id: workspaceId,
        upstream_id: upstreamId,
        tool_ids: newIds,
        changed_tools: toolIds.length,
        config_version: configVersion,
      },
      "approved tools have changed upstream and are held",
    );
  }

  #namedFor(key: string): Set<string> {
    const known = this.#namedByUpstream.get(key);
    if (known !== undefined) {
      return known;
    }
    const named = new Set<string>();
    this.#namedByUpstream.set(key, named);
    if (this.#namedByUpstream.size > this.#deps.maxUpstreams) {
      const [oldest] = this.#namedByUpstream.keys();
      if (oldest !== undefined) {
        this.#namedByUpstream.delete(oldest);
      }
    }
    return named;
  }
}
