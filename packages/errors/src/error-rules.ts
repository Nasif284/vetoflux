/**
 * Rule names our own code puts in `ErrorDetail.rule`; clients read them, so spelling is fixed.
 * Request validation also passes class-validator's own names (`isEmail`), which are not here.
 */
export const ErrorRules = Object.freeze({
  ARGON2ID: "argon2id",
  CURSOR: "cursor",
  DASHBOARD_ORIGIN: "dashboard_origin",
  DATE: "date",
  DISPLAY_NAME: "display_name",
  EMAIL: "email",
  FORMAT: "format",
  IANA_NAME: "iana_name",
  LENGTH: "length",
  NO_CONTROL_CHARACTERS: "no_control_characters",
  NOT_ALLOWED: "not_allowed",
  ONE_OF: "one_of",
  PATTERN: "pattern",
  PRINTABLE_ASCII_1_255: "printable_ascii_1_255",
  RANGE: "range",
  REQUIRED: "required",
  RETURN_PATH: "return_path",
  TIMEOUT: "timeout",
  UNAVAILABLE: "unavailable",
  UUID: "uuid",
} as const);

export type ErrorRule = (typeof ErrorRules)[keyof typeof ErrorRules];
