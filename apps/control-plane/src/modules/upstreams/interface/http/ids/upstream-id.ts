import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";

export const UPSTREAM_ID_PATTERN =
  /^up_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function toPublicUpstreamId(uuid: string): string {
  return `up_${uuid}`;
}

// Security: a malformed id answers the same 404 as an unknown one, and never echoes the input.
export function parseUpstreamId(raw: string): string {
  const uuid = UPSTREAM_ID_PATTERN.exec(raw)?.[1];
  if (uuid === undefined) {
    throw UpstreamsErrors.upstreamNotFound();
  }
  return uuid;
}
