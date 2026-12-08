import { DomainError } from "@vetoflux/errors";

const SHA256_LENGTH = 32;

export class TokenHash {
  readonly #bytes: Uint8Array;

  private constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  static create(bytes: Uint8Array): TokenHash {
    if (bytes.length !== SHA256_LENGTH) {
      throw new DomainError("VF_VALIDATION_FAILED", "Token hash must be 32 bytes.", {
        details: [{ field: "token_hash", rule: "length" }],
      });
    }
    // Copied in and out, so no caller can change the stored hash.
    return new TokenHash(bytes.slice());
  }

  toBytes(): Uint8Array {
    return this.#bytes.slice();
  }
}
