import { randomBytes } from "node:crypto";

/** `byteLength` random bytes from the OS CSPRNG, as base64url without padding (32 bytes → 43 chars). */
export function randomToken(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}
