import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UpstreamName } from "./upstream-name.value-object.ts";

describe("UpstreamName", () => {
  it.each([
    ["an empty string", ""],
    ["one character", "a"],
    ["51 characters", "a".repeat(51)],
    ["an upper-case letter", "Github"],
    ["a space", "git hub"],
    ["surrounding spaces (no trimming)", " github "],
    ["a dot", "git.hub"],
    ["a newline", "github\n"],
    ["a non-ASCII letter", "gïthub"],
  ])("UpstreamName refuses %s", (_label, raw) => {
    try {
      UpstreamName.create(raw);
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      if (!isDomainError(error)) return;
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: "name", rule: ErrorRules.PATTERN }]);
      return;
    }
    throw new Error("expected the call to throw");
  });

  it.each(["ab", "github", "my_server-1", "a".repeat(50)])("UpstreamName accepts %s", (raw) => {
    expect(UpstreamName.create(raw).value).toBe(raw);
  });
});
