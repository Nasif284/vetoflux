import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";

const TOOL_ID = /^tool_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function toPublicToolId(uuid: string): string {
  return `tool_${uuid}`;
}

// Security: a malformed id answers the same 404 as an unknown one, and never echoes the input.
export function parseToolId(raw: string): string {
  const uuid = TOOL_ID.exec(raw)?.[1];
  if (uuid === undefined) {
    throw UpstreamsErrors.toolNotFound();
  }
  return uuid;
}
