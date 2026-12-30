export const ReadinessStatuses = Object.freeze({
  READY: "ready",
  NOT_READY: "not_ready",
} as const);

export type ReadinessStatus = (typeof ReadinessStatuses)[keyof typeof ReadinessStatuses];

export const READINESS_STATUS_VALUES: readonly ReadinessStatus[] = Object.freeze(
  Object.values(ReadinessStatuses),
);
