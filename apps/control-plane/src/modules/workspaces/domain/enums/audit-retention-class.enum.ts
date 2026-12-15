// The same list as the ck_workspaces__audit_retention_class CHECK.
export const AuditRetentionClasses = Object.freeze({
  DAYS_30: "30d",
  YEARS_1: "1y",
  YEARS_3: "3y",
  YEARS_7: "7y",
} as const);

export type AuditRetentionClass =
  (typeof AuditRetentionClasses)[keyof typeof AuditRetentionClasses];

export const AUDIT_RETENTION_CLASS_VALUES: readonly AuditRetentionClass[] = Object.freeze(
  Object.values(AuditRetentionClasses),
);
