import { z } from "zod";

export const AGENT_ID_PATTERN = /^agt_[0-9a-f-]{36}$/;

const agentIdSchema = z.string().regex(AGENT_ID_PATTERN);

/** Null for anything that is not an agent id, so it never reaches an API path. */
export function parseAgentId(raw: string | undefined): string | null {
  const parsed = agentIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
