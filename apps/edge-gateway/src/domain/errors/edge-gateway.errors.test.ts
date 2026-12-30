import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EdgeGatewayErrors } from "./edge-gateway.errors.ts";

describe("EdgeGatewayErrors", () => {
  it.each([
    ["agentKeyInvalid", () => EdgeGatewayErrors.agentKeyInvalid(), ErrorCodes.KEY_INVALID],
    [
      "upstreamNotGranted",
      () => EdgeGatewayErrors.upstreamNotGranted(),
      ErrorCodes.UPSTREAM_NOT_GRANTED,
    ],
    [
      "gatewayUnavailable",
      () => EdgeGatewayErrors.gatewayUnavailable(),
      ErrorCodes.GATEWAY_UNAVAILABLE,
    ],
    [
      "browserRequestRefused",
      () => EdgeGatewayErrors.browserRequestRefused(),
      ErrorCodes.FORBIDDEN,
    ],
    ["requestInvalid", () => EdgeGatewayErrors.requestInvalid(), ErrorCodes.VALIDATION_FAILED],
    ["payloadTooLarge", () => EdgeGatewayErrors.payloadTooLarge(), ErrorCodes.PAYLOAD_TOO_LARGE],
    ["routeNotFound", () => EdgeGatewayErrors.routeNotFound(), ErrorCodes.NOT_FOUND],
    [
      "configInvalid",
      () => EdgeGatewayErrors.configInvalid("bad hash"),
      ErrorCodes.GATEWAY_UNAVAILABLE,
    ],
    ["sessionNotFound", () => EdgeGatewayErrors.sessionNotFound(), ErrorCodes.NOT_FOUND],
    ["toolHeld", () => EdgeGatewayErrors.toolHeld(), ErrorCodes.TOOL_HELD],
    ["toolDisabled", () => EdgeGatewayErrors.toolDisabled(), ErrorCodes.TOOL_DISABLED],
    ["policyBlocked", () => EdgeGatewayErrors.policyBlocked(), ErrorCodes.POLICY_BLOCKED],
    [
      "upstreamUnreachable",
      () => EdgeGatewayErrors.upstreamUnreachable(),
      ErrorCodes.UPSTREAM_UNREACHABLE,
    ],
    [
      "upstreamCallUnfinished",
      () => EdgeGatewayErrors.upstreamCallUnfinished(),
      ErrorCodes.UPSTREAM_UNREACHABLE,
    ],
    [
      "upstreamInvalidResponse",
      () => EdgeGatewayErrors.upstreamInvalidResponse(),
      ErrorCodes.UPSTREAM_INVALID_RESPONSE,
    ],
    [
      "credentialRejected",
      () => EdgeGatewayErrors.credentialRejected(),
      ErrorCodes.CREDENTIAL_REJECTED,
    ],
  ])("%s builds a domain error with its code", (_name, build, code) => {
    const error = build();
    expect(isDomainError(error)).toBe(true);
    expect(error.code).toBe(code);
  });

  it("keeps the cause of gatewayUnavailable for the log", () => {
    const cause = new Error("redis timed out");
    expect(EdgeGatewayErrors.gatewayUnavailable(cause).cause).toBe(cause);
  });

  it("tells a client nothing about why the config is invalid", () => {
    const error = EdgeGatewayErrors.configInvalid("agent key hash is 31 bytes");
    expect(error.message).toBe(EdgeGatewayErrors.gatewayUnavailable().message);
    expect(error.message).not.toContain("31 bytes");
    expect(error.details).toBeUndefined();
  });

  it("keeps the reason of configInvalid in the cause, for the log only", () => {
    const { cause } = EdgeGatewayErrors.configInvalid("agent key hash is 31 bytes");
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toContain("agent key hash is 31 bytes");
  });
});
