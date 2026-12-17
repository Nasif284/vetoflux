export const OutboundEmailStatuses = Object.freeze({
  QUEUED: "queued",
  SENT: "sent",
  FAILED: "failed",
} as const);

export type OutboundEmailStatus =
  (typeof OutboundEmailStatuses)[keyof typeof OutboundEmailStatuses];

export const OUTBOUND_EMAIL_STATUS_VALUES: readonly OutboundEmailStatus[] = Object.freeze(
  Object.values(OutboundEmailStatuses),
);
