import { sha256 } from "@vetoflux/crypto";
import { DomainError } from "@vetoflux/errors";

// 1–255 printable ASCII characters, space included (spec §3.9).
const IDEMPOTENCY_KEY = /^[\x20-\x7e]{1,255}$/;

/**
 * The `Idempotency-Key` header, or undefined when the request has none. Anything else is
 * VF_VALIDATION_FAILED. Security: the value is never copied into the error, because a client may
 * put anything in it and errors are logged.
 */
export function readIdempotencyKey(raw: unknown): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  // Security: a repeated header may reach here as an array; only one plain string is accepted.
  if (typeof raw !== "string" || !IDEMPOTENCY_KEY.test(raw)) {
    throw new DomainError("VF_VALIDATION_FAILED", "Idempotency-Key is not valid.", {
      details: [{ field: "Idempotency-Key", rule: "format" }],
    });
  }
  return raw;
}

/**
 * SHA-256 of the validated body as JSON with keys sorted at every level, so the same request with
 * its fields in another order is still the same request (spec §3.9).
 */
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
