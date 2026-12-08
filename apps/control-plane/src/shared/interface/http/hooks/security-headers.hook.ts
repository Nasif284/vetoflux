// A JSON API needs only these; see docs/specs/s4-foundation.md §4.5 (F5).
export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  // Security: responses can hold tokens and workspace data, so no browser or proxy may cache them.
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-site",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
});

interface HeaderReply {
  headers(values: Record<string, string>): unknown;
}

/** onRequest hook: runs before routing, so 401, 404 and 500 responses carry the headers too. */
export function securityHeadersHook(_request: unknown, reply: HeaderReply): Promise<void> {
  reply.headers({ ...SECURITY_HEADERS });
  return Promise.resolve();
}
