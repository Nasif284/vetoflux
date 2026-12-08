import { createHash } from "node:crypto";

/** SHA-256 of `data` (a string is hashed as UTF-8); returns the 32-byte digest. */
export function sha256(data: Uint8Array | string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(data).digest());
}
