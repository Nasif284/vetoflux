export type SecurityHeaders = Record<string, string>;

export function devSecurityHeaders(): SecurityHeaders {
  return {};
}

export function previewSecurityHeaders(): SecurityHeaders {
  return {};
}
