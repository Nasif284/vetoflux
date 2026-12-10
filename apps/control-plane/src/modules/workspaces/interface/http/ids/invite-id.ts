import { DomainError } from "@vetoflux/errors";

// One spelling only: "inv_" and the canonical lowercase UUID, like `ws_` (spec Q13).
const INVITE_ID = /^inv_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** `inv_` + the invite's dashed lowercase UUID. */
export function toPublicInviteId(uuid: string): string {
  return `inv_${uuid}`;
}

/**
 * The invite UUID inside an `{invite_id}` path segment. Throws VF_NOT_FOUND for anything else: a
 * malformed path id is a 404 (docs/specs/s4-foundation.md §4.8).
 */
export function parseInviteId(raw: string): string {
  const uuid = INVITE_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw new DomainError("VF_NOT_FOUND", "Invite not found.");
  }
  return uuid;
}
