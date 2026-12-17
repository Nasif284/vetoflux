import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

const INVITE_ID = /^inv_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function toPublicInviteId(uuid: string): string {
  return `inv_${uuid}`;
}

export function parseInviteId(raw: string): string {
  const uuid = INVITE_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw WorkspacesErrors.inviteNotFound();
  }
  return uuid;
}
