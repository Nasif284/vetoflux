import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";

const TOOL_FINGERPRINT_ID = /^fp_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function toPublicToolFingerprintId(uuid: string): string {
  return `fp_${uuid}`;
}

// Security: a malformed id answers the same 404 as an unknown one, and never echoes the input.
export function parseToolFingerprintId(raw: string): string {
  const uuid = TOOL_FINGERPRINT_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw UpstreamsErrors.fingerprintNotFound();
  }
  return uuid;
}
