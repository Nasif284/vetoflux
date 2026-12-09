import { timingSafeEqual } from "node:crypto";

/** True when `a` and `b` hold the same bytes; the time taken does not depend on where they differ. */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  // Security: false on a length mismatch before timingSafeEqual, which throws on unequal lengths.
  // This reveals only the length, which is public for hashes and tokens of a fixed size.
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}
