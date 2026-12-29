import { hmacSha256 } from "@vetoflux/crypto";
import type { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import type { IAgentKeyHasher } from "../../../application/ports/services/agent-key-hasher.port.ts";
import { AgentKeyHash } from "../../../domain/value-objects/agent-key-hash.value-object.ts";

// See docs/specs/completed/s4-agents-upstreams.md §3.4: S1 computes the same HMAC to look a key up.
export class HmacAgentKeyHasher implements IAgentKeyHasher {
  readonly #pepper: Uint8Array;

  constructor(pepper: Uint8Array) {
    this.#pepper = new Uint8Array(pepper);
  }

  hash(fullKey: SecretText): AgentKeyHash {
    return AgentKeyHash.create(hmacSha256(this.#pepper, fullKey.reveal()));
  }
}
