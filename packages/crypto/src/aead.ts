import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export interface ISealed {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export function seal(key: Uint8Array, plaintext: Uint8Array, associatedData: Uint8Array): ISealed {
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

export function open(
  key: Uint8Array,
  sealed: ISealed,
  associatedData: Uint8Array,
): Uint8Array | null {
  const { nonce, ciphertext } = sealed;
  if (key.length !== KEY_BYTES || nonce.length !== NONCE_BYTES || ciphertext.length < TAG_BYTES) {
    return null;
  }
  const encrypted = ciphertext.subarray(0, ciphertext.length - TAG_BYTES);
  const tag = ciphertext.subarray(ciphertext.length - TAG_BYTES);
  let head: Buffer | null = null;
  try {
    const decipher = createDecipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(associatedData);
    decipher.setAuthTag(tag);
    head = decipher.update(encrypted);
    const tail = decipher.final();
    // Copied into one array we own, so no plaintext stays behind in Buffer's shared pool.
    const plaintext = new Uint8Array(head.length + tail.length);
    plaintext.set(head, 0);
    plaintext.set(tail, head.length);
    tail.fill(0);
    return plaintext;
  } catch {
    // Security: nothing on a bad tag, not even update()'s bytes, so no unverified plaintext leaks.
    return null;
  } finally {
    head?.fill(0);
  }
}
