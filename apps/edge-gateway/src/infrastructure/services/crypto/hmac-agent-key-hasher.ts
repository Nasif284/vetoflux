import { hmacSha256 } from "@vetoflux/crypto";
import type { IAgentKeyHasher } from "../../../application/ports/services/agent-key-hasher.port.ts";
import type { AgentKey } from "../../../domain/value-objects/agent-key.value-object.ts";

const MIN_PEPPER_BYTES = 32;

export class HmacAgentKeyHasher implements IAgentKeyHasher {
  readonly #pepper: Uint8Array;

  constructor(pepper: Uint8Array) {
    // A bad pepper fails at startup, not on the first request.
    if (pepper.length < MIN_PEPPER_BYTES) {
      throw new Error(`The agent key pepper needs at least ${String(MIN_PEPPER_BYTES)} bytes`);
    }
    this.#pepper = new Uint8Array(pepper);
  }

  hash(key: AgentKey): Uint8Array {
    return hmacSha256(this.#pepper, key.reveal());
  }
}
