export const ToolFingerprintStatuses = Object.freeze({
  PENDING_REVIEW: "pending_review",
  APPROVED: "approved",
  REJECTED: "rejected",
} as const);

export type ToolFingerprintStatus =
  (typeof ToolFingerprintStatuses)[keyof typeof ToolFingerprintStatuses];

export const TOOL_FINGERPRINT_STATUS_VALUES: readonly ToolFingerprintStatus[] = Object.freeze(
  Object.values(ToolFingerprintStatuses),
);
