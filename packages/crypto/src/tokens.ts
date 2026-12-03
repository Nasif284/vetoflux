import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Below 16 bytes (128 bits) a token is guessable enough to matter; above 1 KiB is a bug.
const MIN_TOKEN_BYTES = 16;
const MAX_TOKEN_BYTES = 1024;

/**
 * A random token for refresh tokens and one-time links: `bytes` from the operating system's
 * CSPRNG, as base64url without padding (safe in cookies and URLs). The default 32 bytes is
 * 256 bits.
 */
export function randomToken(bytes = 32): string {
  if (!Number.isInteger(bytes) || bytes < MIN_TOKEN_BYTES || bytes > MAX_TOKEN_BYTES) {
    throw new RangeError(
      `randomToken needs a whole number of bytes from ${String(MIN_TOKEN_BYTES)} to ${String(MAX_TOKEN_BYTES)}`,
    );
  }
  return randomBytes(bytes).toString("base64url");
}

/** SHA-256 digest (32 bytes). Strings are UTF-8 encoded. Used to store tokens by hash only. */
export function sha256(data: string | Uint8Array): Uint8Array {
  return new Uint8Array(createHash("sha256").update(data).digest());
}

/**
 * Compares two byte arrays in time that does not depend on where they differ, so an attacker
 * cannot learn a stored value byte by byte from response times. Different lengths return false
 * at once: the length is not the part being protected.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}
