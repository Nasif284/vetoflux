export const ToolStatuses = Object.freeze({
  ACTIVE: "active",
  HELD: "held",
  DISABLED: "disabled",
} as const);

export type ToolStatus = (typeof ToolStatuses)[keyof typeof ToolStatuses];

export const TOOL_STATUS_VALUES: readonly ToolStatus[] = Object.freeze(Object.values(ToolStatuses));
