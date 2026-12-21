import { randomBytes } from "node:crypto";
import { open, seal } from "./aead.ts";
import type { KeyEncryptionKey } from "./key-encryption-key.ts";

const DEK_BYTES = 32;
// Security: a purpose label, so data can never be unwrapped as a DEK, nor a DEK opened as data.
const DATA_LABEL = "vetoflux/data/v1|";

const encoder = new TextEncoder();

export interface Envelope {
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

/** Encrypts under a fresh data key, wrapped by the KEK; both are bound to the associated data. */
export async function sealEnvelope(
  kek: KeyEncryptionKey,
  plaintext: Uint8Array,
  associatedData: string,
): Promise<Envelope> {
  // Security: zero the bytes randomBytes returned, not a copy of them (best effort, spec §6).
  const dek = randomBytes(DEK_BYTES);
  try {
    const sealed = seal(dek, plaintext, encoder.encode(DATA_LABEL + associatedData));
    const wrappedDek = await kek.wrap(dek, associatedData);
    return { ciphertext: sealed.ciphertext, nonce: sealed.nonce, wrappedDek, kekId: kek.id };
  } finally {
    dek.fill(0);
  }
}

/** Returns null when the KEK id, the wrapped key, the associated data or the data tag fails. */
export async function openEnvelope(
  kek: KeyEncryptionKey,
  envelope: Envelope,
  associatedData: string,
): Promise<Uint8Array | null> {
  if (envelope.kekId !== kek.id) {
    return null;
  }
  const dek = await kek.unwrap(envelope.wrappedDek, associatedData);
  if (dek === null) {
    return null;
  }
  try {
    const sealed = { nonce: envelope.nonce, ciphertext: envelope.ciphertext };
    return open(dek, sealed, encoder.encode(DATA_LABEL + associatedData));
  } finally {
    dek.fill(0);
  }
}
