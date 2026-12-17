export const CENSOR = "[redacted]";

const SENSITIVE_KEYS = [
  "password",
  "token",
  "api_key",
  "secret",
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
