import { createHash } from "node:crypto";
import type { IAgentKeyHasher } from "../../../../src/modules/agents/application/ports/services/agent-key-hasher.port.ts";
import { AgentKeyHash } from "../../../../src/modules/agents/domain/value-objects/agent-key-hash.value-object.ts";
import type { SecretText } from "../../../../src/shared/domain/value-objects/secret-text.value-object.ts";

export class FakeAgentKeyHasher implements IAgentKeyHasher {
  readonly hashedKeys: string[] = [];

  hash(fullKey: SecretText): AgentKeyHash {
    this.hashedKeys.push(fullKey.reveal());
    return AgentKeyHash.create(FakeAgentKeyHasher.expected(fullKey.reveal()));
  }

  static expected(fullKey: string): Uint8Array {
    return new Uint8Array(createHash("sha256").update(`fake-pepper:${fullKey}`).digest());
  }
}
