import type { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";

export interface IAgentKeySecretGenerator {
  random(): SecretText;
}
