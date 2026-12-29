import type { IAgentKeySecretGenerator } from "../../../../src/modules/agents/application/ports/services/agent-key-secret-generator.port.ts";
import { SecretText } from "../../../../src/shared/domain/value-objects/secret-text.value-object.ts";

const RANDOM_LENGTH = 43;

export class FixedAgentKeySecretGenerator implements IAgentKeySecretGenerator {
  readonly issued: string[] = [];
  #output: string | null = null;

  returnNext(value: string): void {
    this.#output = value;
  }

  random(): SecretText {
    const forced = this.#output;
    this.#output = null;
    const value =
      forced ?? `Rnd${String(this.issued.length + 1)}`.padEnd(RANDOM_LENGTH, "x").slice(0, 43);
    this.issued.push(value);
    return SecretText.of(value);
  }
}
