import { open, seal } from "@vetoflux/crypto";

const NONCE_BYTES = 12;

export interface IEmailPayloadBinding {
  rowId: string;
  template: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function associatedDataOf(binding: IEmailPayloadBinding): Uint8Array {
  return encoder.encode(`${binding.rowId}|${binding.template}`);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((entry) => typeof entry === "string");
}

export function sealEmailPayload(
  key: Uint8Array,
  binding: IEmailPayloadBinding,
  payload: Readonly<Record<string, string>>,
): Uint8Array<ArrayBuffer> {
  const plaintext = encoder.encode(JSON.stringify(payload));
  const sealed = seal(key, plaintext, associatedDataOf(binding));
  const payloadEnc = new Uint8Array(sealed.nonce.length + sealed.ciphertext.length);
  payloadEnc.set(sealed.nonce, 0);
  payloadEnc.set(sealed.ciphertext, sealed.nonce.length);
  return payloadEnc;
}

export function openEmailPayload(
  key: Uint8Array,
  binding: IEmailPayloadBinding,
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
    return null;
  }
  return isStringRecord(parsed) ? parsed : null;
}
