import { SharedErrors } from "../errors/shared.errors.ts";

const SHA256_LENGTH = 32;

export class TokenHash {
  readonly #bytes: Uint8Array;

  private constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  static create(bytes: Uint8Array): TokenHash {
    if (bytes.length !== SHA256_LENGTH) {
      throw SharedErrors.tokenHashWrongLength();
    }
    // Copied in and out, so no caller can change the stored hash.
    return new TokenHash(bytes.slice());
  }

  toBytes(): Uint8Array {
    return this.#bytes.slice();
  }
}
