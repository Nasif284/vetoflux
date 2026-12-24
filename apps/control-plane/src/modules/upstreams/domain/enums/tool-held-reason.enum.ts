export const ToolHeldReasons = Object.freeze({
  NEW: "new",
  CHANGED: "changed",
} as const);

export type ToolHeldReason = (typeof ToolHeldReasons)[keyof typeof ToolHeldReasons];

export const TOOL_HELD_REASON_VALUES: readonly ToolHeldReason[] = Object.freeze(
  Object.values(ToolHeldReasons),
);
