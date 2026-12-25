export const ToolChangeDetectors = Object.freeze({
  SYNC_JOB: "sync_job",
  PERSON: "person",
} as const);

export type ToolChangeDetector = (typeof ToolChangeDetectors)[keyof typeof ToolChangeDetectors];

export const TOOL_CHANGE_DETECTOR_VALUES: readonly ToolChangeDetector[] = Object.freeze(
  Object.values(ToolChangeDetectors),
);
