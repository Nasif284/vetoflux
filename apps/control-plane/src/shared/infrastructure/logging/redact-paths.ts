const S4_SENSITIVE_KEYS = [
  "access_token",
  "refresh_token",
  "id_token",
  "code",
  "code_verifier",
  "password_hash",
  "accessToken",
  "refreshToken",
  "idToken",
  "codeVerifier",
  "passwordHash",
  "credential",
  "username",
] as const;

export const S4_REDACT_PATHS: readonly string[] = Object.freeze([
  ...S4_SENSITIVE_KEYS,
  ...S4_SENSITIVE_KEYS.map((key) => `*.${key}`),
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
]);
