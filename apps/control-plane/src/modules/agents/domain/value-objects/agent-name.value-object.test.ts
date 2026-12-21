import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentName } from "./agent-name.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("AgentName", () => {
  it.each([
    ["an empty name", ""],
    ["1 character", "a"],
    ["51 characters", "a".repeat(51)],
    ["an upper case letter", "Support-bot"],
    ["a space", "support bot"],
    ["a leading space (no trimming)", " support-bot"],
    ["a trailing space (no trimming)", "support-bot "],
    ["a trailing line break", "support-bot\n"],
    ["an underscore", "support_bot"],
    ["a dot", "support.bot"],
    ["a non-ASCII letter", "supportböt"],
    ["an emoji", "support-🤖"],
  ])("refuses %s", (_label, raw) => {
    const error = thrown(() => AgentName.create(raw));
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "name", rule: ErrorRules.PATTERN }]);
  });

  it.each([
    ["2 characters", "ab"],
    ["50 characters", "a".repeat(50)],
    ["digits and dashes", "agent-007"],
    ["only digits", "42"],
    ["only dashes", "--"],
  ])("accepts %s", (_label, raw) => {
    expect(AgentName.create(raw).value).toBe(raw);
  });

  it("equals another AgentName with the same value", () => {
    expect(AgentName.create("support-bot").equals(AgentName.create("support-bot"))).toBe(true);
    expect(AgentName.create("support-bot").equals(AgentName.create("billing-bot"))).toBe(false);
  });
});
