import type { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import type { AgentKeyHash } from "../../../domain/value-objects/agent-key-hash.value-object.ts";

export interface AgentKeyHasher {
  /** The keyed HMAC-SHA-256 of the full key: deterministic, so S1 can look a key up by it. */
  hash(fullKey: SecretText): AgentKeyHash;
}
