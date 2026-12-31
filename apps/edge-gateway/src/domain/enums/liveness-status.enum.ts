export const LivenessStatuses = Object.freeze({
  OK: "ok",
  DRAINING: "draining",
} as const);

export type LivenessStatus = (typeof LivenessStatuses)[keyof typeof LivenessStatuses];

export const LIVENESS_STATUS_VALUES: readonly LivenessStatus[] = Object.freeze(
  Object.values(LivenessStatuses),
);
