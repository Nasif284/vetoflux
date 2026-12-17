import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

const MEMBER_ID = /^mem_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function toPublicMemberId(uuid: string): string {
  return `mem_${uuid}`;
}

export function parseMemberId(raw: string): string {
  const uuid = MEMBER_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw WorkspacesErrors.memberNotFound();
  }
  return uuid;
}
