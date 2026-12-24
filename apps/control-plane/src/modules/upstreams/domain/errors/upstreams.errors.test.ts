import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  UPSTREAM_SYNC_FAILURE_VALUES,
  UpstreamSyncFailures,
} from "../enums/upstream-sync-failure.enum.ts";
import { UpstreamsErrors } from "./upstreams.errors.ts";

const UNREACHABLE_FAILURES = [
  UpstreamSyncFailures.UNREACHABLE,
  UpstreamSyncFailures.TLS_FAILED,
  UpstreamSyncFailures.TIMEOUT,
  UpstreamSyncFailures.HTTP_STATUS,
  UpstreamSyncFailures.REDIRECT_REFUSED,
  UpstreamSyncFailures.BLOCKED_ADDRESS,
];

describe("UpstreamsErrors.upstreamSyncFailed", () => {
  it("answers a blocked address exactly like an unreachable upstream, without a cause", () => {
    const blocked = UpstreamsErrors.upstreamSyncFailed(UpstreamSyncFailures.BLOCKED_ADDRESS);
    const unreachable = UpstreamsErrors.upstreamSyncFailed(UpstreamSyncFailures.UNREACHABLE);

    expect(blocked.code).toBe(unreachable.code);
    expect(blocked.message).toBe(unreachable.message);
    expect(blocked.details).toEqual(unreachable.details);
    expect(blocked.retryAfterSeconds).toBe(unreachable.retryAfterSeconds);
    expect(blocked.cause).toBeUndefined();
  });

  it.each(UNREACHABLE_FAILURES)("maps %s to VF_UPSTREAM_UNREACHABLE", (failure) => {
    const error = UpstreamsErrors.upstreamSyncFailed(failure);

    expect(error.code).toBe(ErrorCodes.UPSTREAM_UNREACHABLE);
  });

  it("maps a rejected credential to VF_CREDENTIAL_REJECTED", () => {
    const error = UpstreamsErrors.upstreamSyncFailed(UpstreamSyncFailures.CREDENTIAL_REJECTED);

    expect(error.code).toBe(ErrorCodes.CREDENTIAL_REJECTED);
  });

  it.each([
    [UpstreamSyncFailures.TOO_LARGE, ErrorRules.LENGTH],
    [UpstreamSyncFailures.INVALID_RESPONSE, ErrorRules.FORMAT],
  ])("maps %s to VF_UPSTREAM_INVALID_RESPONSE with the rule %s on tools", (failure, rule) => {
    const error = UpstreamsErrors.upstreamSyncFailed(failure);

    expect(error.code).toBe(ErrorCodes.UPSTREAM_INVALID_RESPONSE);
    expect(error.details).toEqual([{ field: "tools", rule }]);
  });

  it.each(UPSTREAM_SYNC_FAILURE_VALUES)("gives a DomainError for %s", (failure) => {
    expect(isDomainError(UpstreamsErrors.upstreamSyncFailed(failure))).toBe(true);
  });

  it.each(UNREACHABLE_FAILURES)("does not name the category %s in the message", (failure) => {
    const error = UpstreamsErrors.upstreamSyncFailed(failure);

    expect(error.message).not.toContain(failure);
  });
});
