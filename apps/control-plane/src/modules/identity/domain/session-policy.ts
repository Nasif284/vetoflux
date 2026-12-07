/** Access tokens live 15 minutes (api.md Authentication). */
export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;

/**
 * Refresh tokens live 14 days (db doc), counted from sign-in, not from the last refresh
 * (spec Q7): a session ends 14 days after it started however often it was refreshed.
 */
export const REFRESH_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
