import { z } from "zod";

export const TOOL_ID_PATTERN = /^tool_[0-9a-f-]{36}$/;
export const FINGERPRINT_ID_PATTERN = /^fp_[0-9a-f-]{36}$/;

const toolIdSchema = z.string().regex(TOOL_ID_PATTERN);

/** Null for anything that is not a tool id, so it never reaches an API path. */
export function parseToolId(raw: string | undefined): string | null {
  const parsed = toolIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
