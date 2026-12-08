import { v7 } from "uuid";

/** A new time-ordered UUID (RFC 9562 version 7), lowercase with hyphens. */
export function newUuidV7(): string {
  return v7();
}
