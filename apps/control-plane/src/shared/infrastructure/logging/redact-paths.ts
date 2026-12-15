// S4's OAuth and session values, added to packages/logger's redact paths (s4-foundation §4.10).
const S4_SENSITIVE_KEYS = [
  "access_token",
  "refresh_token",
  "id_token",
  "code",
  "code_verifier",
  "password_hash",
  // Security: the API's own bodies name the same values in camelCase.
  "accessToken",
  "refreshToken",
  "idToken",
  "codeVerifier",
  "passwordHash",
] as const;

export const S4_REDACT_PATHS: readonly string[] = Object.freeze([
  ...S4_SENSITIVE_KEYS,
  ...S4_SENSITIVE_KEYS.map((key) => `*.${key}`),
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
]);
