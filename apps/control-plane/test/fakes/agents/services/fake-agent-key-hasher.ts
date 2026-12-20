import { createHash } from "node:crypto";
import type { AgentKeyHasher } from "../../../../src/modules/agents/application/ports/services/agent-key-hasher.port.ts";
import { AgentKeyHash } from "../../../../src/modules/agents/domain/value-objects/agent-key-hash.value-object.ts";
import type { SecretText } from "../../../../src/shared/domain/value-objects/secret-text.value-object.ts";

/** Deterministic and never the identity: SHA-256 of a fixed label and the key. */
export class FakeAgentKeyHasher implements AgentKeyHasher {
  readonly hashedKeys: string[] = [];

  hash(fullKey: SecretText): AgentKeyHash {
    this.hashedKeys.push(fullKey.reveal());
    return AgentKeyHash.create(FakeAgentKeyHasher.expected(fullKey.reveal()));
  }

  /** The bytes `hash` produces for `fullKey`, for assertions. */
  static expected(fullKey: string): Uint8Array {
    return new Uint8Array(createHash("sha256").update(`fake-pepper:${fullKey}`).digest());
  }
}
