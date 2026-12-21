import { AgentsErrors } from "../errors/agents.errors.ts";

// Agent names are used in policy rules, so a small fixed alphabet.
const NAME_PATTERN = /^[a-z0-9-]{2,50}$/;

export class AgentName {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): AgentName {
    if (!NAME_PATTERN.test(raw)) {
      throw AgentsErrors.nameInvalid();
    }
    return new AgentName(raw);
  }

  equals(other: AgentName): boolean {
    return this.value === other.value;
  }
}
