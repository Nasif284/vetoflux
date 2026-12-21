import { AgentsErrors } from "../errors/agents.errors.ts";

const HASH_BYTES = 32;

/** The HMAC-SHA-256 of a full agent key: the only form in which a key is stored. */
export class AgentKeyHash {
  readonly #bytes: Uint8Array;

  private constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  static create(bytes: Uint8Array): AgentKeyHash {
    if (bytes.length !== HASH_BYTES) {
      throw AgentsErrors.keyMaterialInvalid();
    }
    return new AgentKeyHash(new Uint8Array(bytes));
  }

  bytes(): Uint8Array {
    return new Uint8Array(this.#bytes);
  }
}
