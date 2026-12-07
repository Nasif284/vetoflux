import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Sealed layout: version (1 byte) | nonce (12 bytes) | ciphertext | tag (16 bytes).
// The version byte lets a later format (for example a KMS-wrapped data key) be told apart.
const VERSION = 0x01;
const KEY_BYTES = 32; // AES-256
const NONCE_BYTES = 12; // the GCM standard size; a fresh random one for every message
const TAG_BYTES = 16; // the full GCM tag; shorter tags are easier to forge
const HEADER_BYTES = 1 + NONCE_BYTES;
const MIN_SEALED_BYTES = HEADER_BYTES + TAG_BYTES;

/**
 * Thrown by `openWithAad` for every kind of failure: wrong key, wrong associated data, a changed
 * or truncated message, an unknown version. One fixed message on purpose, so the error never
 * tells an attacker which part of their forgery was wrong.
 */
export class DecryptionError extends Error {
  override readonly name = "DecryptionError";

  constructor() {
    super("decryption failed");
  }
}

function checkKey(key: Uint8Array): void {
  if (key.length !== KEY_BYTES) {
    throw new RangeError(`AES-256-GCM needs a ${String(KEY_BYTES)}-byte key`);
  }
}

/**
 * Encrypts and authenticates `plaintext` with AES-256-GCM. `aad` (associated data) is not
 * encrypted but is bound to the result: opening with different `aad` fails. Use it to tie a
 * ciphertext to where it is stored (for example its table and row ID), so a value copied into
 * another row cannot be decrypted there.
 */
export function sealWithAad(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Uint8Array {
  checkKey(key);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return new Uint8Array(Buffer.concat([Buffer.from([VERSION]), nonce, ciphertext, tag]));
}

/** Reverses `sealWithAad`. Returns the plaintext, or throws DecryptionError. */
export function openWithAad(key: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Uint8Array {
  checkKey(key);
  if (sealed.length < MIN_SEALED_BYTES || sealed[0] !== VERSION) {
    throw new DecryptionError();
  }
  const nonce = sealed.subarray(1, HEADER_BYTES);
  const ciphertext = sealed.subarray(HEADER_BYTES, sealed.length - TAG_BYTES);
  const tag = sealed.subarray(sealed.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    // final() checks the tag. No plaintext is returned unless the whole message is authentic.
    return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
  } catch {
    // Node's own message is dropped on purpose; see DecryptionError.
    throw new DecryptionError();
  }
}

/** Where the data-encryption key comes from. KMS implements this from Day 4. */
export interface KeyProvider {
  dataKey(): Promise<Uint8Array>;
}

/**
 * A key held in memory, loaded from config. It stands in for KMS in local development and
 * tests (timeline Day 4). It keeps its own copy, so the caller can wipe its array afterwards.
 */
export function localKeyProvider(key: Uint8Array): KeyProvider {
  checkKey(key);
  const copy = new Uint8Array(key);
  return {
    dataKey: () => Promise.resolve(new Uint8Array(copy)),
  };
}
