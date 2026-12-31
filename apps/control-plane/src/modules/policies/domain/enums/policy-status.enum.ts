export const PolicyStatuses = Object.freeze({
  DRAFT: "draft",
  PUBLISHED: "published",
  SUPERSEDED: "superseded",
  DISCARDED: "discarded",
} as const);

export type PolicyStatus = (typeof PolicyStatuses)[keyof typeof PolicyStatuses];

export const POLICY_STATUS_VALUES: readonly PolicyStatus[] = Object.freeze(
  Object.values(PolicyStatuses),
);
