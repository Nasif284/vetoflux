import {
  TransportFailures,
  UpstreamRequestError,
  type TransportFailure,
} from "@vetoflux/mcp-transport";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";

// Every other failure can also happen after the upstream has received the call.
const FAILURES_BEFORE_SENDING: ReadonlySet<TransportFailure> = new Set([
  TransportFailures.BLOCKED_ADDRESS,
  TransportFailures.TLS_FAILED,
]);

/** The answer was dropped, because too many bytes of answers are in memory. */
export class NoAnswerRoomError extends Error {
  override readonly name = "NoAnswerRoomError";

  constructor() {
    super("Too many answer bytes are held");
  }
}

/** Turns a transport failure into the gateway's own error; any other error stays as it is. */
export function toUpstreamError(error: unknown, options: { readonly isCall: boolean }): unknown {
  if (error instanceof NoAnswerRoomError) {
    return options.isCall
      ? EdgeGatewayErrors.callAnswerDropped(error)
      : EdgeGatewayErrors.gatewayUnavailable(error);
  }
  if (!(error instanceof UpstreamRequestError)) {
    return error;
  }
  switch (error.failure) {
    case TransportFailures.CREDENTIAL_REJECTED:
      return EdgeGatewayErrors.credentialRejected();
    case TransportFailures.REDIRECT_REFUSED:
    case TransportFailures.TOO_LARGE:
    case TransportFailures.INVALID_RESPONSE:
      return EdgeGatewayErrors.upstreamInvalidResponse(error);
    case TransportFailures.UNREACHABLE:
    case TransportFailures.BLOCKED_ADDRESS:
    case TransportFailures.TLS_FAILED:
    case TransportFailures.TIMEOUT:
    case TransportFailures.HTTP_STATUS:
    case TransportFailures.ABORTED:
      return options.isCall && !FAILURES_BEFORE_SENDING.has(error.failure)
        ? EdgeGatewayErrors.upstreamCallUnfinished(error)
        : EdgeGatewayErrors.upstreamUnreachable(error);
  }
}
