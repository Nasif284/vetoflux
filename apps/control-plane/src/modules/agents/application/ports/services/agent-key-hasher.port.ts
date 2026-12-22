import type { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import type { AgentKeyHash } from "../../../domain/value-objects/agent-key-hash.value-object.ts";

export interface AgentKeyHasher {
  hash(fullKey: SecretText): AgentKeyHash;
}
