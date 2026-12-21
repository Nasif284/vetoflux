import { AgentsErrors } from "../errors/agents.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class AgentId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): AgentId {
    if (!UUID_PATTERN.test(raw)) {
      throw AgentsErrors.agentIdInvalid();
    }
    return new AgentId(raw.toLowerCase());
  }

  equals(other: AgentId): boolean {
    return this.value === other.value;
  }
}
