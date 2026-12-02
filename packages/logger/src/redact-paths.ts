// Keys whose values must never reach a log line in plain text (CLAUDE.md security rules).
// Each sensitive key is listed at the top level and one level down ("*.key").
// The list is frozen so no module can drop a path at runtime.

/** Value written in place of a redacted field. */
export const CENSOR = "[redacted]";

const SENSITIVE_KEYS = [
  // Credentials.
  "password",
  "token",
  "api_key",
  "secret",
  // Tool call arguments and LLM prompts can carry customer data and credentials.
  "args",
  "arguments",
  "prompt",
  "messages",
] as const;

export const REDACT_PATHS: readonly string[] = Object.freeze([
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-vf-service-token"]',
  ...SENSITIVE_KEYS,
  ...SENSITIVE_KEYS.map((key) => `*.${key}`),
]);
