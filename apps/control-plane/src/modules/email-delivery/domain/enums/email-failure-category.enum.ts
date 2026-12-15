// Retryable reasons; LINK_OFF_ORIGIN means the worker's DASHBOARD_ORIGIN needs fixing.
export const TransientFailureCategories = Object.freeze({
  PROVIDER_UNAVAILABLE: "provider_unavailable",
  TIMEOUT: "timeout",
  LINK_OFF_ORIGIN: "link_off_origin",
} as const);

export const PermanentFailureCategories = Object.freeze({
  PROVIDER_REJECTED: "provider_rejected",
  PAYLOAD_UNREADABLE: "payload_unreadable",
  LINK_EXPIRED: "link_expired",
} as const);

// Security: only these codes are stored, never provider text (ck_email_outbox__last_error).
export const EmailFailureCategories = Object.freeze({
  ...TransientFailureCategories,
  ...PermanentFailureCategories,
  ROW_INVALID: "row_invalid",
} as const);

export type TransientFailureCategory =
  (typeof TransientFailureCategories)[keyof typeof TransientFailureCategories];

export type PermanentFailureCategory =
  (typeof PermanentFailureCategories)[keyof typeof PermanentFailureCategories];

export type EmailFailureCategory =
  (typeof EmailFailureCategories)[keyof typeof EmailFailureCategories];

export const EMAIL_FAILURE_CATEGORY_VALUES: readonly EmailFailureCategory[] = Object.freeze(
  Object.values(EmailFailureCategories),
);
