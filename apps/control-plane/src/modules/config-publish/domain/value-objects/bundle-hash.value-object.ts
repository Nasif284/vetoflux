import { ConfigPublishErrors } from "../errors/config-publish.errors.ts";

const SHA256_LENGTH = 32;
const HEX = /^[0-9a-f]{64}$/;

/** SHA-256 of the exact bytes written to the config store. */
export class BundleHash {
  readonly #bytes: Uint8Array;

  private constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  static create(bytes: Uint8Array): BundleHash {
    if (bytes.length !== SHA256_LENGTH) {
      throw ConfigPublishErrors.bundleHashInvalid();
    }
    return new BundleHash(Uint8Array.from(bytes));
  }

  static fromHex(text: string): BundleHash {
    if (!HEX.test(text)) {
      throw ConfigPublishErrors.bundleHashInvalid();
    }
    return new BundleHash(Uint8Array.from(Buffer.from(text, "hex")));
  }

  toBytes(): Uint8Array {
    return Uint8Array.from(this.#bytes);
  }

  toHex(): string {
    return Buffer.from(this.#bytes).toString("hex");
  }
}
