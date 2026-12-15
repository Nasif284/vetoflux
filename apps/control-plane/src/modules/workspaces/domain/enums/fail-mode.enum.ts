// The same list as the ck_workspaces__fail_mode_* CHECKs.
export const FailModes = Object.freeze({
  CLOSED: "closed",
  OPEN: "open",
} as const);

export type FailMode = (typeof FailModes)[keyof typeof FailModes];

export const FAIL_MODE_VALUES: readonly FailMode[] = Object.freeze(Object.values(FailModes));
