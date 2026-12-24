export const ToolListFilters = Object.freeze({
  ACTIVE: "active",
  HELD: "held",
  DISABLED: "disabled",
} as const);

export type ToolListFilter = (typeof ToolListFilters)[keyof typeof ToolListFilters];

export const TOOL_LIST_FILTER_VALUES: readonly ToolListFilter[] = Object.freeze(
  Object.values(ToolListFilters),
);
