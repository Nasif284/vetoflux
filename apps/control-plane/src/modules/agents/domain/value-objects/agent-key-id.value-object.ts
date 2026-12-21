import { AgentsErrors } from "../errors/agents.errors.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class AgentKeyId {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): AgentKeyId {
    if (!UUID_PATTERN.test(raw)) {
      throw AgentsErrors.agentKeyIdInvalid();
    }
    return new AgentKeyId(raw.toLowerCase());
  }

  equals(other: AgentKeyId): boolean {
    return this.value === other.value;
  }
}
