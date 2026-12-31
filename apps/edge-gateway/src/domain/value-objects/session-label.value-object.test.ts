import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { SessionLabel } from "./session-label.value-object.ts";

function failureOf(raw: string): unknown {
  try {
    SessionLabel.create(raw);
  } catch (error) {
    return error;
  }
  return null;
}

describe("SessionLabel", () => {
  it.each([
    ["an empty value", ""],
    ["129 characters", "a".repeat(129)],
    ["a line break", "run\n1"],
    ["a trailing line break", "run-1\n"],
    ["a tab", "run\t1"],
    ["a null byte", "run\u00001"],
    ["the delete character", "run\u007f"],
    ["a non-ASCII letter", "run-é"],
  ])("refuses %s", (_case, raw) => {
    const error = failureOf(raw);
    expect(isDomainError(error)).toBe(true);
    expect(error).toMatchObject({ code: ErrorCodes.VALIDATION_FAILED });
  });

  it("does not echo the refused value", () => {
    const error = failureOf("secret-marker\n");
    expect(isDomainError(error)).toBe(true);
    if (isDomainError(error)) {
      expect(error.message).not.toContain("secret-marker");
      expect(JSON.stringify(error.details ?? null)).not.toContain("secret-marker");
    }
  });

  it.each([
    ["one character", "a"],
    ["128 characters", "a".repeat(128)],
    ["a space and a tilde", " run ~ 1 "],
  ])("accepts %s unchanged", (_case, raw) => {
    expect(SessionLabel.create(raw).value).toBe(raw);
  });
});
