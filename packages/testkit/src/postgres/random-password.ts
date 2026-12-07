import { randomBytes } from "node:crypto";

/**
 * A throwaway password for one test run: 32 random bytes as 64 lowercase hex characters,
 * so it needs no encoding in a connection URL.
 */
export function newRandomPassword(): string {
  // Security: random bytes from the OS, no algorithm of our own. packages/crypto does not exist
  // yet; this is test-only (spec testkit-postgres Q3).
  return randomBytes(32).toString("hex");
}
