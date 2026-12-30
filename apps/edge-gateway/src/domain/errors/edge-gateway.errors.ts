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

  gatewayUnavailable: unavailable,

  // Security: the reason goes only into the cause, for the log; it must not hold a config value.
  configInvalid: (reason: string) => unavailable(new Error(`Invalid workspace config: ${reason}`)),
} as const;
