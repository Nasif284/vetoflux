export const ToolScopes = Object.freeze({
  ALL: "all",
  LISTED: "listed",
} as const);

export type ToolScope = (typeof ToolScopes)[keyof typeof ToolScopes];

export const TOOL_SCOPE_VALUES: readonly ToolScope[] = Object.freeze(Object.values(ToolScopes));
