import { randomToken } from "@vetoflux/crypto";
import { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import type { AgentKeySecretGenerator } from "../../../application/ports/services/agent-key-secret-generator.port.ts";

const SECRET_BYTES = 32;

export class RandomAgentKeySecretGenerator implements AgentKeySecretGenerator {
  random(): SecretText {
    return SecretText.of(randomToken(SECRET_BYTES));
  }
}
