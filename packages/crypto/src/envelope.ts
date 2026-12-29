import { randomBytes } from "node:crypto";
import { open, seal } from "./aead.ts";
import type { IKeyEncryptionKey } from "./key-encryption-key.ts";

const DEK_BYTES = 32;
// Security: a purpose label, so data can never be unwrapped as a DEK, nor a DEK opened as data.
const DATA_LABEL = "vetoflux/data/v1|";

const encoder = new TextEncoder();

export interface IEnvelope {
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

export async function sealEnvelope(
  kek: IKeyEncryptionKey,
  plaintext: Uint8Array,
  associatedData: string,
): Promise<IEnvelope> {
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

export async function openEnvelope(
  kek: IKeyEncryptionKey,
  envelope: IEnvelope,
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
