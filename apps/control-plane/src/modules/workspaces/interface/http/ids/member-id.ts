import { DomainError } from "@vetoflux/errors";

// One spelling only: "mem_" and the canonical lowercase UUID, like `ws_` (spec Q13).
const MEMBER_ID = /^mem_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** `mem_` + the membership's dashed lowercase UUID. */
export function toPublicMemberId(uuid: string): string {
  return `mem_${uuid}`;
}

/**
 * The membership UUID inside a `{member_id}` path segment. Throws VF_NOT_FOUND for anything else,
 * a `usr_` id included: a malformed path id is a 404 (docs/specs/s4-foundation.md §4.8).
 */
export function parseMemberId(raw: string): string {
  const uuid = MEMBER_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw new DomainError("VF_NOT_FOUND", "Member not found.");
  }
  return uuid;
}
