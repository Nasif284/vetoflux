/** Rule names our code puts in ErrorDetail.rule; request validation adds class-validator names. */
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
