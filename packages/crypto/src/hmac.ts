import { createHmac } from "node:crypto";

const MIN_KEY_BYTES = 32;

/** Plain HMAC-SHA-256 with no key-length check; for test vectors only, not exported from index. */
export function computeHmacSha256(key: Uint8Array, data: Uint8Array | string): Uint8Array {
  return new Uint8Array(createHmac("sha256", key).update(data).digest());
}

/** HMAC-SHA-256 (32-byte result); throws when the key is shorter than 32 bytes. */
export function hmacSha256(key: Uint8Array, data: Uint8Array | string): Uint8Array {
  // Security: a short key makes the HMAC guessable offline; refuse it instead of hashing weakly.
  if (key.length < MIN_KEY_BYTES) {
    throw new Error(`HMAC key must be at least ${String(MIN_KEY_BYTES)} bytes`);
  }
  return computeHmacSha256(key, data);
}
