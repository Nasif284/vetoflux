import { ErrorRules } from "@vetoflux/errors";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";
import { ToolDefinition } from "./tool-definition.value-object.ts";

const MAX_TOOLS = 1000;

/** The whole tool list of one upstream: one invalid tool refuses all of it. */
export class ListedTools {
  readonly definitions: readonly ToolDefinition[];

  private constructor(definitions: readonly ToolDefinition[]) {
    this.definitions = Object.freeze([...definitions]);
  }

  static create(raw: readonly unknown[]): ListedTools {
    if (raw.length > MAX_TOOLS) {
      throw UpstreamsErrors.upstreamInvalidResponse("tools", ErrorRules.LENGTH);
    }
    const definitions = raw.map((tool) => ToolDefinition.create(tool));
    // Security: with two tools of one name, a review could approve one and S1 could call the other.
    if (new Set(definitions.map((tool) => tool.name.value)).size !== definitions.length) {
      throw UpstreamsErrors.upstreamInvalidResponse("tools.name", ErrorRules.NOT_ALLOWED);
    }
    return new ListedTools(definitions);
  }
}
