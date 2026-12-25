import { ErrorRules } from "@vetoflux/errors";
import { SharedErrors } from "../errors/shared.errors.ts";

const MAX_LENGTH = 128;
const MAX_NAMES = 200;
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.\-/]+$/;

export class ToolName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string, field = "toolName"): ToolName {
    if (raw.length < 1 || raw.length > MAX_LENGTH) {
      throw SharedErrors.toolNamesInvalid(field, ErrorRules.LENGTH);
    }
    if (!TOOL_NAME_PATTERN.test(raw)) {
      throw SharedErrors.toolNamesInvalid(field, ErrorRules.PATTERN);
    }
    return new ToolName(raw);
  }
}

export class ToolNames {
  readonly values: readonly string[];

  private constructor(values: readonly string[]) {
    this.values = Object.freeze([...values]);
  }

  static create(raw: readonly string[], field = "toolNames"): ToolNames {
    if (raw.length > MAX_NAMES) {
      throw SharedErrors.toolNamesInvalid(field, ErrorRules.LENGTH);
    }
    if (new Set(raw).size !== raw.length) {
      throw SharedErrors.toolNamesInvalid(field, ErrorRules.NOT_ALLOWED);
    }
    return new ToolNames(raw.map((name) => ToolName.create(name, field).value));
  }

  isEmpty(): boolean {
    return this.values.length === 0;
  }
}
