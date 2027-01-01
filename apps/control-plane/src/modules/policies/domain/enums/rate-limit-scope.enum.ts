export const RateLimitScopes = Object.freeze({
  POLICY_VALIDATION: "policy_validation",
  POLICY_VALIDATION_USER: "policy_validation_user",
} as const);

export type RateLimitScope = (typeof RateLimitScopes)[keyof typeof RateLimitScopes];

export const RATE_LIMIT_SCOPE_VALUES: readonly RateLimitScope[] = Object.freeze(
  Object.values(RateLimitScopes),
);
