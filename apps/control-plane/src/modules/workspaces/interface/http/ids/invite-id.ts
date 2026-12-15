import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

// One spelling only: "inv_" and the canonical lowercase UUID, like `ws_` (spec Q13).
const INVITE_ID = /^inv_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** `inv_` + the invite's dashed lowercase UUID. */
export function toPublicInviteId(uuid: string): string {
  return `inv_${uuid}`;
}

/** The invite UUID in `{invite_id}`; anything else is VF_NOT_FOUND (s4-foundation §4.8). */
export function parseInviteId(raw: string): string {
  const uuid = INVITE_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw WorkspacesErrors.inviteNotFound();
  }
  return uuid;
}
