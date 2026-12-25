import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";

// Security: a malformed id answers the same 404 as an unknown one or another workspace's.
export function checkedToolId(raw: string): ToolId {
  try {
    return ToolId.create(raw);
  } catch {
    throw UpstreamsErrors.toolNotFound();
  }
}

export function checkedToolFingerprintId(raw: string): ToolFingerprintId {
  try {
    return ToolFingerprintId.create(raw);
  } catch {
    throw UpstreamsErrors.fingerprintNotFound();
  }
}
