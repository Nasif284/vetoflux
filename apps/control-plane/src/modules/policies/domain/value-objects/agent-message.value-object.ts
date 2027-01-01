import { PoliciesErrors } from "../errors/policies.errors.ts";
import { lineProblem } from "../services/rule-text.ts";

const MAX_CODE_POINTS = 500;

export class AgentMessage {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string, field = "agentMessage"): AgentMessage {
    const problem = lineProblem(raw, MAX_CODE_POINTS);
    if (problem !== null) {
      throw PoliciesErrors.ruleInvalid(field, problem);
    }
    return new AgentMessage(raw);
  }

  equals(other: AgentMessage): boolean {
    return this.value === other.value;
  }
}
