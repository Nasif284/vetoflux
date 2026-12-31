import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { TransportFailures, UpstreamRequestError } from "@vetoflux/mcp-transport";
import { describe, expect, it } from "vitest";
import { NoAnswerRoomError, toUpstreamError } from "./upstream-failure.ts";

const { UPSTREAM_UNREACHABLE, UPSTREAM_INVALID_RESPONSE, CREDENTIAL_REJECTED } = ErrorCodes;

describe("toUpstreamError", () => {
  it.each([
    [TransportFailures.CREDENTIAL_REJECTED, CREDENTIAL_REJECTED],
    [TransportFailures.REDIRECT_REFUSED, UPSTREAM_INVALID_RESPONSE],
    [TransportFailures.TOO_LARGE, UPSTREAM_INVALID_RESPONSE],
    [TransportFailures.INVALID_RESPONSE, UPSTREAM_INVALID_RESPONSE],
    [TransportFailures.UNREACHABLE, UPSTREAM_UNREACHABLE],
    [TransportFailures.BLOCKED_ADDRESS, UPSTREAM_UNREACHABLE],
    [TransportFailures.TLS_FAILED, UPSTREAM_UNREACHABLE],
    [TransportFailures.TIMEOUT, UPSTREAM_UNREACHABLE],
    [TransportFailures.HTTP_STATUS, UPSTREAM_UNREACHABLE],
    [TransportFailures.ABORTED, UPSTREAM_UNREACHABLE],
  ])("turns %s into %s", (failure, code) => {
    expect(toUpstreamError(new UpstreamRequestError(failure), { isCall: false })).toMatchObject({
      code,
    });
  });

  it.each([
    [TransportFailures.UNREACHABLE, false],
    [TransportFailures.TIMEOUT, false],
    [TransportFailures.HTTP_STATUS, false],
    [TransportFailures.ABORTED, false],
    [TransportFailures.BLOCKED_ADDRESS, undefined],
    [TransportFailures.TLS_FAILED, undefined],
  ])("tells the agent not to repeat a call that may have run (%s)", (failure, retryable) => {
    const error = toUpstreamError(new UpstreamRequestError(failure), { isCall: true });

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: UPSTREAM_UNREACHABLE, retryable });
  });

  it.each([
    [true, false],
    [false, undefined],
  ])("answers 503 when no room is left (call: %s)", (isCall, retryable) => {
    const error = toUpstreamError(new NoAnswerRoomError(), { isCall });

    expect(error).toMatchObject({ code: ErrorCodes.GATEWAY_UNAVAILABLE, retryable });
  });

  it("leaves another error as it is", () => {
    const error = new TypeError("x");

    expect(toUpstreamError(error, { isCall: true })).toBe(error);
  });
});
