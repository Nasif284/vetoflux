export const RateLimitScopes = Object.freeze({
  UPSTREAM_CONNECTION: "upstream_connection",
} as const);

export type RateLimitScope = (typeof RateLimitScopes)[keyof typeof RateLimitScopes];

export const RATE_LIMIT_SCOPE_VALUES: readonly RateLimitScope[] = Object.freeze(
  Object.values(RateLimitScopes),
);
