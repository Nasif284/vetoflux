export const AuthTypes = Object.freeze({
  NONE: "none",
  BEARER: "bearer",
  CUSTOM_HEADER: "custom_header",
  BASIC: "basic",
} as const);

export type AuthType = (typeof AuthTypes)[keyof typeof AuthTypes];

export const AUTH_TYPE_VALUES: readonly AuthType[] = Object.freeze(Object.values(AuthTypes));
