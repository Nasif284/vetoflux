import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";
import { UpstreamName } from "./upstream-name.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("UpstreamName", () => {
  it.each([
    ["an empty name", ""],
    ["1 character", "a"],
    ["51 characters", "a".repeat(51)],
    ["an upper case letter", "GitHub"],
    ["a space", "git hub"],
    ["a trailing line break", "github\n"],
    ["a dot", "git.hub"],
    ["a slash", "git/hub"],
    ["a path traversal", "../github"],
    ["a percent escape", "git%2fhub"],
    ["a non-ASCII letter", "githüb"],
  ])("answers %s exactly like an upstream that is not granted", (_label, raw) => {
    const error = thrown(() => UpstreamName.create(raw));
    const notGranted = EdgeGatewayErrors.upstreamNotGranted();
    expect(error.code).toBe(ErrorCodes.UPSTREAM_NOT_GRANTED);
    expect(error.message).toBe(notGranted.message);
    expect(error.details).toEqual(notGranted.details);
  });

  it.each([
    ["2 characters", "ab"],
    ["50 characters", "a".repeat(50)],
    ["digits, dashes and underscores", "my_server-2"],
  ])("accepts %s", (_label, raw) => {
    expect(UpstreamName.create(raw).value).toBe(raw);
  });

  it("parses a malformed name to null and a valid one to its value", () => {
    expect(UpstreamName.parse("../github")).toBeNull();
    expect(UpstreamName.parse("github")?.value).toBe("github");
  });

  it("equals another UpstreamName with the same value", () => {
    expect(UpstreamName.create("github").equals(UpstreamName.create("github"))).toBe(true);
    expect(UpstreamName.create("github").equals(UpstreamName.create("linear"))).toBe(false);
  });
});
