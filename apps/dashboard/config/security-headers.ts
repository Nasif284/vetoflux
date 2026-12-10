export type SecurityHeaders = Record<string, string>;

const DEFAULT_API_ORIGIN = "http://localhost:3000";

function commonHeaders(): SecurityHeaders {
  return {
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}

/**
 * Security: dev CSP loosens only script-src/style-src/connect-src for Vite's React preamble
 * and HMR websocket; framing and object embeds stay forbidden.
 */
export function devSecurityHeaders(apiOrigin: string = DEFAULT_API_ORIGIN): SecurityHeaders {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin} ws://localhost:5173`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  return {
    ...commonHeaders(),
    "Content-Security-Policy": csp,
  };
}

/**
 * Security: production/preview headers forbid framing, inline scripts/styles, and any
 * network connection outside 'self' and the configured API origin.
 */
export function previewSecurityHeaders(apiOrigin: string = DEFAULT_API_ORIGIN): SecurityHeaders {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  return {
    ...commonHeaders(),
    "Content-Security-Policy": csp,
  };
}
