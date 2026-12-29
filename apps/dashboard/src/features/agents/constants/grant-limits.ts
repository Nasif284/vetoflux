import type { GrantToolScope } from "../interfaces/agents.interfaces.ts";
import type { ILimitRange } from "./agent-limits.ts";

export const ToolScopes = {
  ALL: "all",
  LISTED: "listed",
} as const satisfies Record<string, GrantToolScope>;

export const MAX_GRANT_TOOLS = 200;
export const MAX_TOOL_NAME_LENGTH = 128;
export const OUTPUT_TOKENS_RANGE: ILimitRange = { min: 1, max: 200_000 };
