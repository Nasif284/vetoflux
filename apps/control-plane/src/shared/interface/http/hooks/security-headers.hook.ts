export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-site",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
});

interface HeaderReply {
  headers(values: Record<string, string>): unknown;
}

export function securityHeadersHook(_request: unknown, reply: HeaderReply): Promise<void> {
  reply.headers({ ...SECURITY_HEADERS });
  return Promise.resolve();
}
