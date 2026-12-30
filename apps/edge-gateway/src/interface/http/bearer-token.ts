const BEARER = /^Bearer ([^\s,]+)$/i;

/** Null when the header is missing or is not a bearer token. */
export function bearerTokenOf(authorization: string | undefined): string | null {
  return BEARER.exec(authorization ?? "")?.[1] ?? null;
}
