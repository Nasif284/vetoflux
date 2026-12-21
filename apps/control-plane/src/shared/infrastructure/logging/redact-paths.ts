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
  "password",
  "secret",
] as const;

const UPSTREAM_CREDENTIAL_KEYS = ["credential", "username", "password", "secret"] as const;

// Security: credentials two levels down too, so a logged req.body or res.data still hides them.
export const S4_REDACT_PATHS: readonly string[] = Object.freeze([
  ...S4_SENSITIVE_KEYS,
  ...S4_SENSITIVE_KEYS.map((key) => `*.${key}`),
  ...UPSTREAM_CREDENTIAL_KEYS.map((key) => `*.*.${key}`),
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
]);
