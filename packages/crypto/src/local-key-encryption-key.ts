import { open, seal } from "./aead.ts";
import type { KeyEncryptionKey } from "./key-encryption-key.ts";

const NONCE_BYTES = 12;
const KEY_BYTES = 32;
// Security: a purpose label, so a wrapped DEK can never be opened as data, nor data as a DEK.
const DEK_LABEL = "vetoflux/dek/v1|";

const encoder = new TextEncoder();

/** A KEK held in process memory; stands in for KMS until the KMS adapter exists. */
export class LocalKeyEncryptionKey implements KeyEncryptionKey {
  readonly id: string;
  readonly #key: Uint8Array;

  constructor(id: string, keyBytes: Uint8Array) {
    // A bad key fails at startup, not as a 500 on the first credential saved.
    if (keyBytes.length !== KEY_BYTES || id === "") {
      throw new Error(`A local KEK needs a non-empty id and ${String(KEY_BYTES)} key bytes`);
    }
    this.id = id;
    // Security: a private copy, so the caller cannot change or read the key through its array.
    this.#key = new Uint8Array(keyBytes);
  }

  wrap(dataKey: Uint8Array, context: string): Promise<Uint8Array> {
    const sealed = seal(this.#key, dataKey, encoder.encode(DEK_LABEL + context));
    const wrapped = new Uint8Array(sealed.nonce.length + sealed.ciphertext.length);
    wrapped.set(sealed.nonce, 0);
    wrapped.set(sealed.ciphertext, sealed.nonce.length);
    return Promise.resolve(wrapped);
  }

  unwrap(wrapped: Uint8Array, context: string): Promise<Uint8Array | null> {
    const sealed = {
      nonce: wrapped.subarray(0, NONCE_BYTES),
      ciphertext: wrapped.subarray(NONCE_BYTES),
    };
    return Promise.resolve(open(this.#key, sealed, encoder.encode(DEK_LABEL + context)));
  }
}
