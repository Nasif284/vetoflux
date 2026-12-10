import { open, seal } from "@vetoflux/crypto";

const NONCE_BYTES = 12;

export interface EmailPayloadBinding {
  rowId: string;
  template: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

// Security: the associated data binds the ciphertext to its row and template, so a payload
// copied into another row, or read as another template, does not decrypt.
function associatedDataOf(binding: EmailPayloadBinding): Uint8Array {
  return encoder.encode(`${binding.rowId}|${binding.template}`);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((entry) => typeof entry === "string");
}

// The stored format is the 12-byte nonce followed by the ciphertext with its tag. Throws if the
// key is not 32 bytes.
export function sealEmailPayload(
  key: Uint8Array,
  binding: EmailPayloadBinding,
  payload: Readonly<Record<string, string>>,
): Uint8Array<ArrayBuffer> {
  const plaintext = encoder.encode(JSON.stringify(payload));
  const sealed = seal(key, plaintext, associatedDataOf(binding));
  const payloadEnc = new Uint8Array(sealed.nonce.length + sealed.ciphertext.length);
  payloadEnc.set(sealed.nonce, 0);
  payloadEnc.set(sealed.ciphertext, sealed.nonce.length);
  return payloadEnc;
}

// Null on any failure (wrong key, row or template, changed bytes, not a JSON object of strings);
// never throws, so the worker handles every unreadable row the same way.
export function openEmailPayload(
  key: Uint8Array,
  binding: EmailPayloadBinding,
  payloadEnc: Uint8Array,
): Record<string, string> | null {
  const plaintext = open(
    key,
    { nonce: payloadEnc.subarray(0, NONCE_BYTES), ciphertext: payloadEnc.subarray(NONCE_BYTES) },
    associatedDataOf(binding),
  );
  if (plaintext === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(plaintext));
  } catch {
    // Not JSON or not UTF-8: an unreadable row, reported as null like a failed decryption.
    return null;
  }
  return isStringRecord(parsed) ? parsed : null;
}
