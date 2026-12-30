import { DomainError, ErrorCodes } from "@vetoflux/errors";

function unavailable(cause?: unknown): DomainError {
  return new DomainError(
    ErrorCodes.GATEWAY_UNAVAILABLE,
    "The gateway cannot check this request safely right now.",
    { cause },
  );
}

export const EdgeGatewayErrors = {
  // Security: one answer for every key, agent and workspace problem, so a caller learns nothing.
  agentKeyInvalid: () => new DomainError(ErrorCodes.KEY_INVALID, "The agent key is not valid."),

  // Security: one answer for an unknown upstream and one without a grant, so names cannot be guessed.
  upstreamNotGranted: () =>
    new DomainError(ErrorCodes.UPSTREAM_NOT_GRANTED, "The agent has no access to this upstream."),

  // Security: agents are not browsers, so an Origin header means a web page is calling (DNS rebinding).
  browserRequestRefused: () =>
    new DomainError(ErrorCodes.FORBIDDEN, "Requests from a browser are not accepted."),

  requestInvalid: () => new DomainError(ErrorCodes.VALIDATION_FAILED, "The request is not valid."),

  lengthRequired: () =>
    new DomainError(ErrorCodes.LENGTH_REQUIRED, "The request needs a Content-Length header."),

  payloadTooLarge: () =>
    new DomainError(ErrorCodes.PAYLOAD_TOO_LARGE, "The request body is too large."),

  routeNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Not found."),

  sessionNotFound: () =>
    new DomainError(ErrorCodes.NOT_FOUND, "The session is unknown or has expired."),

  toolHeld: () =>
    new DomainError(ErrorCodes.TOOL_HELD, "The tool is new or has changed and awaits a review."),

  toolDisabled: () =>
    new DomainError(ErrorCodes.TOOL_DISABLED, "An admin has turned this tool off."),

  policyBlocked: () => new DomainError(ErrorCodes.POLICY_BLOCKED, "The policy blocks this call."),

  upstreamUnreachable: (cause?: unknown) =>
    new DomainError(ErrorCodes.UPSTREAM_UNREACHABLE, "The upstream could not be reached.", {
      cause,
    }),

  upstreamCallUnfinished: (cause?: unknown) =>
    new DomainError(
      ErrorCodes.UPSTREAM_UNREACHABLE,
      "The upstream did not finish its answer. The call may have run.",
      // Security: the call may have changed something, so an agent must not repeat it by itself.
      { cause, retryable: false },
    ),

  callAnswerDropped: (cause?: unknown) =>
    new DomainError(
      ErrorCodes.GATEWAY_UNAVAILABLE,
      "The gateway could not take in the answer. The call may have run.",
      // Security: the call may have changed something, so an agent must not repeat it by itself.
      { cause, retryable: false },
    ),

  upstreamInvalidResponse: (cause?: unknown) =>
    new DomainError(
      ErrorCodes.UPSTREAM_INVALID_RESPONSE,
      "The upstream's answer was refused. If this was a call, it may have run.",
      { cause },
    ),

  credentialRejected: () =>
    new DomainError(ErrorCodes.CREDENTIAL_REJECTED, "The upstream refused the credential."),

  gatewayUnavailable: unavailable,

  // Security: the reason goes only into the cause, for the log; it must not hold a config value.
  configInvalid: (reason: string) => unavailable(new Error(`Invalid workspace config: ${reason}`)),
} as const;
