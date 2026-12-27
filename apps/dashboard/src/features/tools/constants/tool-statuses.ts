import type { ToolStatus } from "../interfaces/tools.interfaces.ts";

export const ToolStatuses = {
  HELD: "held",
  ACTIVE: "active",
  DISABLED: "disabled",
} as const satisfies Record<string, ToolStatus>;

export const STATUS_LABELS: Record<ToolStatus, string> = {
  held: "Held",
  active: "Active",
  disabled: "Disabled",
};

export const ALL_STATUSES = "all";

export type StatusFilter = ToolStatus | typeof ALL_STATUSES;

export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = { ...STATUS_LABELS, all: "All" };
