export const RateLimitScopes = Object.freeze({
  PASSWORD_FORGOT_BY_EMAIL: "password_forgot_by_email",
  PASSWORD_FORGOT_BY_IP: "password_forgot_by_ip",
  PASSWORD_RESET_BY_IP: "password_reset_by_ip",
} as const);

export type RateLimitScope = (typeof RateLimitScopes)[keyof typeof RateLimitScopes];

export const RATE_LIMIT_SCOPE_VALUES: readonly RateLimitScope[] = Object.freeze(
  Object.values(RateLimitScopes),
);
