export const CheckStatuses = Object.freeze({
  OK: "ok",
  FAILED: "failed",
} as const);

export type CheckStatus = (typeof CheckStatuses)[keyof typeof CheckStatuses];

export const CHECK_STATUS_VALUES: readonly CheckStatus[] = Object.freeze(
  Object.values(CheckStatuses),
);
