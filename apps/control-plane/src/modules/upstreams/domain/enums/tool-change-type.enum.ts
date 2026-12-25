export const ToolChangeTypes = Object.freeze({
  DISCOVERED: "discovered",
  DEFINITION_CHANGED: "definition_changed",
  APPROVED: "approved",
  REJECTED: "rejected",
  REMOVED: "removed",
} as const);

export type ToolChangeType = (typeof ToolChangeTypes)[keyof typeof ToolChangeTypes];

export const TOOL_CHANGE_TYPE_VALUES: readonly ToolChangeType[] = Object.freeze(
  Object.values(ToolChangeTypes),
);
