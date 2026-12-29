import type { UpstreamStatus } from "../interfaces/upstreams.interfaces.ts";

export const UpstreamStatuses = {
  ACTIVE: "active",
  UNREACHABLE: "unreachable",
  DISABLED: "disabled",
} as const satisfies Record<string, UpstreamStatus>;

export const STATUS_LABELS: Record<UpstreamStatus, string> = {
  active: "Active",
  unreachable: "Unreachable",
  disabled: "Disabled",
};
