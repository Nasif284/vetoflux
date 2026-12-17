import { timingSafeEqual } from "node:crypto";

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  // Security: timingSafeEqual throws on unequal lengths; a fixed-size secret's length is public.
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}
