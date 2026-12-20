export const UpstreamStatuses = Object.freeze({
  ACTIVE: "active",
  UNREACHABLE: "unreachable",
  DISABLED: "disabled",
} as const);

export type UpstreamStatus = (typeof UpstreamStatuses)[keyof typeof UpstreamStatuses];

export const UPSTREAM_STATUS_VALUES: readonly UpstreamStatus[] = Object.freeze(
  Object.values(UpstreamStatuses),
);
