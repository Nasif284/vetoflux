import { open, seal, sha256 } from "@vetoflux/crypto";
import type { ISessionOwner } from "../../../application/ports/services/session-token.port.ts";

const NONCE_BYTES = 12;
const encoder = new TextEncoder();

/** Seals text into base64url; it opens only with the same key and binding. */
export function sealText(key: Uint8Array, text: string, binding: string): string {
  const { nonce, ciphertext } = seal(key, encoder.encode(text), encoder.encode(binding));
  return Buffer.concat([nonce, ciphertext]).toString("base64url");
}

/** Null for text that is malformed, changed, or sealed with another key or binding. */
export function openText(key: Uint8Array, sealed: string, binding: string): string | null {
  const bytes = Buffer.from(sealed, "base64url");
  // Node skips characters that are not base64url, so only an exact round trip proves the format.
  if (bytes.toString("base64url") !== sealed) {
    return null;
  }
  const parts = {
    nonce: bytes.subarray(0, NONCE_BYTES),
    ciphertext: bytes.subarray(NONCE_BYTES),
  };
  const plaintext = open(key, parts, encoder.encode(binding));
  return plaintext === null ? null : decode(plaintext);
}

/** Names the owner in a binding, so the sealed text opens for exactly the same four values. */
export function ownerBinding({ workspaceId, agentId, upstreamId, baseUrl }: ISessionOwner): string {
  return `${workspaceId}|${agentId}|${upstreamId}|${hexHashOf(baseUrl)}`;
}

export function hexHashOf(data: Uint8Array | string): string {
  return Buffer.from(sha256(data)).toString("hex");
}

function decode(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}
