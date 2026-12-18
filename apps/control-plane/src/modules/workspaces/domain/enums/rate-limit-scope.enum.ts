export const RateLimitScopes = Object.freeze({
  INVITE_PREVIEW_BY_IP: "invite_preview_by_ip",
  INVITE_SIGN_UP_BY_IP: "invite_sign_up_by_ip",
  INVITE_SIGN_UP_BY_TOKEN: "invite_sign_up_by_token",
} as const);

export type RateLimitScope = (typeof RateLimitScopes)[keyof typeof RateLimitScopes];

export const RATE_LIMIT_SCOPE_VALUES: readonly RateLimitScope[] = Object.freeze(
  Object.values(RateLimitScopes),
);
