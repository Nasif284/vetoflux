import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** AES-256-GCM output: `ciphertext` has the 16-byte tag appended; `nonce` is 12 bytes. */
export interface Sealed {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

/**
 * Encrypts `plaintext` with a 32-byte `key` and a fresh random nonce, binding `associatedData`
 * (not stored; the caller passes the same bytes to `open`). Throws if the key is not 32 bytes.
 */
export function seal(key: Uint8Array, plaintext: Uint8Array, associatedData: Uint8Array): Sealed {
  if (key.length !== KEY_BYTES) {
    throw new Error(`AES-256-GCM key must be ${String(KEY_BYTES)} bytes`);
  }
  // Security: a random 96-bit nonce per message; GCM breaks if a nonce repeats under one key.
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(associatedData);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  return { nonce: new Uint8Array(nonce), ciphertext: new Uint8Array(encrypted) };
}

/**
 * Decrypts a value from `seal`. Returns null on any failure (wrong key, changed ciphertext,
 * nonce, tag or associated data, malformed input); never throws.
 */
export function open(
  key: Uint8Array,
  sealed: Sealed,
  associatedData: Uint8Array,
): Uint8Array | null {
  const { nonce, ciphertext } = sealed;
  if (key.length !== KEY_BYTES || nonce.length !== NONCE_BYTES || ciphertext.length < TAG_BYTES) {
    return null;
  }
  const encrypted = ciphertext.subarray(0, ciphertext.length - TAG_BYTES);
  const tag = ciphertext.subarray(ciphertext.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(associatedData);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return new Uint8Array(plaintext);
  } catch {
    // Security: final() throws when the tag does not verify. Return nothing, not even the
    // bytes update() already produced, so unauthenticated plaintext never leaves this function.
    return null;
  }
}
