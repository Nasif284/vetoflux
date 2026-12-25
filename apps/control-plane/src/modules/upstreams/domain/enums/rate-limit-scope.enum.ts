export const RateLimitScopes = Object.freeze({
  UPSTREAM_CONNECTION: "upstream_connection",
  UPSTREAM_CONNECTION_USER: "upstream_connection_user",
} as const);

export type RateLimitScope = (typeof RateLimitScopes)[keyof typeof RateLimitScopes];

export const RATE_LIMIT_SCOPE_VALUES: readonly RateLimitScope[] = Object.freeze(
  Object.values(RateLimitScopes),
);
