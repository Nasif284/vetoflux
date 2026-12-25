export const UpstreamSyncFailures = Object.freeze({
  UNREACHABLE: "unreachable",
  BLOCKED_ADDRESS: "blocked_address",
  TLS_FAILED: "tls_failed",
  TIMEOUT: "timeout",
  HTTP_STATUS: "http_status",
  CREDENTIAL_REJECTED: "credential_rejected",
  REDIRECT_REFUSED: "redirect_refused",
  TOO_LARGE: "too_large",
  INVALID_RESPONSE: "invalid_response",
} as const);

export type UpstreamSyncFailure = (typeof UpstreamSyncFailures)[keyof typeof UpstreamSyncFailures];

export const UPSTREAM_SYNC_FAILURE_VALUES: readonly UpstreamSyncFailure[] = Object.freeze(
  Object.values(UpstreamSyncFailures),
);
