import { z } from "zod";

export const UPSTREAM_ID_PATTERN = /^up_[0-9a-f-]{36}$/;

const upstreamIdSchema = z.string().regex(UPSTREAM_ID_PATTERN);

/** Null for anything that is not an upstream id, so it never reaches an API path. */
export function parseUpstreamId(raw: string | undefined): string | null {
  const parsed = upstreamIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
