import { DomainError } from "@vetoflux/errors";

// base64url without padding; 64 characters is far more than a UUID needs (48).
const CURSOR = /^[A-Za-z0-9_-]{1,64}$/;
// One spelling only: the canonical lowercase dashed UUID, as the database returns it.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The cursor a page hands out: base64url of the last listed id (spec §3.7). */
export function encodeCursor(id: string): string {
  return Buffer.from(id, "utf8").toString("base64url");
}

/**
 * The id inside a cursor. Not signed: a forged cursor can only move within rows that row-level
 * security already lets the caller read (spec §3.7). Anything that is not a cursor this API
 * could have handed out is VF_VALIDATION_FAILED.
 */
export function decodeCursor(cursor: string): string {
  // Checked first, because Node's base64url decoder skips characters it does not know.
  if (!CURSOR.test(cursor)) {
    throw invalidCursor();
  }
  const id = Buffer.from(cursor, "base64url").toString("utf8");
  if (!UUID.test(id)) {
    throw invalidCursor();
  }
  return id;
}

function invalidCursor(): DomainError {
  return new DomainError("VF_VALIDATION_FAILED", "Cursor is not valid.", {
    details: [{ field: "cursor", rule: "cursor" }],
  });
}
