import type { ApiHeaderOptions } from "@nestjs/swagger";
import { sha256 } from "@vetoflux/crypto";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

// 1–255 printable ASCII characters, space included (spec §3.9).
const IDEMPOTENCY_KEY = /^[\x20-\x7e]{1,255}$/;

export const IDEMPOTENCY_KEY_HEADER: ApiHeaderOptions = {
  name: "Idempotency-Key",
  required: false,
  description: "1–255 printable ASCII characters; a repeat returns the first answer.",
};

/** The `Idempotency-Key` header or undefined. Security: its value never enters the error. */
export function readIdempotencyKey(raw: unknown): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  // Security: a repeated header may reach here as an array; only one plain string is accepted.
  if (typeof raw !== "string" || !IDEMPOTENCY_KEY.test(raw)) {
    throw WorkspacesErrors.idempotencyKeyInvalid();
  }
  return raw;
}

/** SHA-256 of the body as key-sorted JSON, so field order does not matter (spec §3.9). */
export function requestHashOf(body: object): Uint8Array {
  return sha256(JSON.stringify(sortedKeys(body)));
}

function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortedKeys);
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      // JSON.stringify drops undefined anyway; removing it here makes that explicit.
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => [key, sortedKeys(item)]);
    return Object.fromEntries(entries);
  }
  return value;
}
