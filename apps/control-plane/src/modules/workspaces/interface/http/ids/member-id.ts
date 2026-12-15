import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

// One spelling only: "mem_" and the canonical lowercase UUID, like `ws_` (spec Q13).
const MEMBER_ID = /^mem_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** `mem_` + the membership's dashed lowercase UUID. */
export function toPublicMemberId(uuid: string): string {
  return `mem_${uuid}`;
}

/** The membership UUID in `{member_id}`; anything else, `usr_` ids included, is VF_NOT_FOUND. */
export function parseMemberId(raw: string): string {
  const uuid = MEMBER_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw WorkspacesErrors.memberNotFound();
  }
  return uuid;
}
