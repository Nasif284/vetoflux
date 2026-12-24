export const PublicationErrors = Object.freeze({
  REDIS_AHEAD: "redis_ahead",
  REDIS_UNAVAILABLE: "redis_unavailable",
  BUILD_FAILED: "build_failed",
} as const);

export type PublicationError = (typeof PublicationErrors)[keyof typeof PublicationErrors];

export const PUBLICATION_ERROR_VALUES: readonly PublicationError[] = Object.freeze(
  Object.values(PublicationErrors),
);
