export const PublicationStatuses = Object.freeze({
  PENDING: "pending",
  WRITTEN: "written",
  SUPERSEDED: "superseded",
  FAILED: "failed",
} as const);

export type PublicationStatus = (typeof PublicationStatuses)[keyof typeof PublicationStatuses];

export const PUBLICATION_STATUS_VALUES: readonly PublicationStatus[] = Object.freeze(
  Object.values(PublicationStatuses),
);
