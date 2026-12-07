import type {
  SecureToken,
  SecureTokenFactory,
} from "../../application/ports/secure-token-factory.ts";

/**
 * Predictable tokens for tests. The "hash" is not a real hash: each distinct token string gets
 * the next number, written into 32 bytes, so two different tokens never share a hash.
 */
export class FakeSecureTokenFactory implements SecureTokenFactory {
  readonly #hashes = new Map<string, Uint8Array>();
  #created = 0;

  create(): SecureToken {
    this.#created += 1;
    const token = `fake-token-${String(this.#created)}`;
    return { token, hash: this.hash(token) };
  }

  hash(token: string): Uint8Array {
    let hash = this.#hashes.get(token);
    if (hash === undefined) {
      hash = new Uint8Array(32);
      new DataView(hash.buffer).setUint32(28, this.#hashes.size + 1);
      this.#hashes.set(token, hash);
    }
    return hash.slice();
  }
}
