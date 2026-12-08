// OAuth and session values that S4 handles. Added to packages/logger's built-in paths through
// createLogger's extraRedactPaths (docs/specs/s4-foundation.md §4.10).
const S4_SENSITIVE_KEYS = [
  "access_token",
  "refresh_token",
  "id_token",
  "code",
  "code_verifier",
  "password_hash",
] as const;

export const S4_REDACT_PATHS: readonly string[] = Object.freeze([
  ...S4_SENSITIVE_KEYS,
  ...S4_SENSITIVE_KEYS.map((key) => `*.${key}`),
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
]);
