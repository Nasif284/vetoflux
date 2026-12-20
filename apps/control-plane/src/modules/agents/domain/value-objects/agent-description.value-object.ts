import { ErrorRules } from "@vetoflux/errors";
import { PlainTextName } from "../../../../shared/domain/value-objects/plain-text-name.value-object.ts";
import { AgentsErrors } from "../errors/agents.errors.ts";

const MAX_CODE_POINTS = 500;

export class AgentDescription {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): AgentDescription {
    // Security: line breaks and bidi characters could fake lines or reverse text in the UI.
    const cleaned = PlainTextName.oneLine(raw);
    if (Array.from(cleaned).length > MAX_CODE_POINTS) {
      throw AgentsErrors.descriptionInvalid(ErrorRules.LENGTH);
    }
    return new AgentDescription(cleaned);
  }

  equals(other: AgentDescription): boolean {
    return this.value === other.value;
  }
}
