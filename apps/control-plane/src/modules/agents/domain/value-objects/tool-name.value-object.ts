import { ErrorRules } from "@vetoflux/errors";
import { AgentsErrors } from "../errors/agents.errors.ts";

const FIELD = "allowedToolNames";
const MAX_LENGTH = 128;
const MAX_NAMES = 200;
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.\-/]+$/;

export class ToolName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): ToolName {
    if (raw.length < 1 || raw.length > MAX_LENGTH) {
      throw AgentsErrors.grantInvalid(FIELD, ErrorRules.LENGTH);
    }
    if (!TOOL_NAME_PATTERN.test(raw)) {
      throw AgentsErrors.grantInvalid(FIELD, ErrorRules.PATTERN);
    }
    return new ToolName(raw);
  }
}

/** The tool names a listed grant allows: at most 200, no duplicates, in the given order. */
export class ToolNames {
  readonly values: readonly string[];

  private constructor(values: readonly string[]) {
    this.values = Object.freeze([...values]);
  }

  static create(raw: readonly string[]): ToolNames {
    if (raw.length > MAX_NAMES) {
      throw AgentsErrors.grantInvalid(FIELD, ErrorRules.LENGTH);
    }
    if (new Set(raw).size !== raw.length) {
      throw AgentsErrors.grantInvalid(FIELD, ErrorRules.NOT_ALLOWED);
    }
    return new ToolNames(raw.map((name) => ToolName.create(name).value));
  }

  isEmpty(): boolean {
    return this.values.length === 0;
  }
}
