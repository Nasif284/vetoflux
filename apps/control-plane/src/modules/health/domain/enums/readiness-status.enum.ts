// Only READY: a service that is not ready answers with an error, not with a status.
export const ReadinessStatuses = Object.freeze({
  READY: "ready",
} as const);

export type ReadinessStatus = (typeof ReadinessStatuses)[keyof typeof ReadinessStatuses];

export const READINESS_STATUS_VALUES: readonly ReadinessStatus[] = Object.freeze(
  Object.values(ReadinessStatuses),
);
