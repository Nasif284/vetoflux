import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ToolName, ToolNames } from "./tool-name.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(fn: () => unknown, rule: string, field = "toolNames"): void {
  const error = thrown(fn);
  expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
  expect(error.details).toEqual([{ field, rule }]);
}

describe("ToolName", () => {
  it.each([
    ["an empty name", "", ErrorRules.LENGTH],
    ["129 characters", "a".repeat(129), ErrorRules.LENGTH],
    ["a space", "read file", ErrorRules.PATTERN],
    ["a colon", "fs:read", ErrorRules.PATTERN],
    ["a line break", "read\nfile", ErrorRules.PATTERN],
    ["a non-ASCII letter", "lés", ErrorRules.PATTERN],
    ["a star", "read*", ErrorRules.PATTERN],
  ])("refuses %s", (_label, raw, rule) => {
    expectRefused(() => ToolName.create(raw), rule, "toolName");
  });

  it("accepts a name of 1 character and a name of 128 characters", () => {
    expect(ToolName.create("a").value).toBe("a");
    expect(ToolName.create("a".repeat(128)).value).toBe("a".repeat(128));
  });

  it("accepts letters, digits, underscore, dot, dash and slash", () => {
    expect(ToolName.create("Fs_read.v2-beta/list").value).toBe("Fs_read.v2-beta/list");
  });
});

describe("ToolNames", () => {
  it("refuses 201 names", () => {
    const names = Array.from({ length: 201 }, (_, i) => `tool_${String(i)}`);
    expectRefused(() => ToolNames.create(names), ErrorRules.LENGTH);
  });

  it("accepts 200 names", () => {
    const names = Array.from({ length: 200 }, (_, i) => `tool_${String(i)}`);
    expect(ToolNames.create(names).values).toHaveLength(200);
  });

  it("refuses a duplicate name", () => {
    expectRefused(() => ToolNames.create(["read", "write", "read"]), ErrorRules.NOT_ALLOWED);
  });

  it("refuses a name that breaks the single name rules", () => {
    expectRefused(() => ToolNames.create(["read", "bad name"]), ErrorRules.PATTERN);
    expectRefused(() => ToolNames.create(["read", ""]), ErrorRules.LENGTH);
  });

  it("names the field the caller gives, for a bad list and for a bad name", () => {
    const field = "allowedToolNames";
    expectRefused(() => ToolNames.create(["a", "a"], field), ErrorRules.NOT_ALLOWED, field);
    expectRefused(() => ToolNames.create(["bad name"], field), ErrorRules.PATTERN, field);
  });

  it("does not speak of agent grants, because listed upstream tools use it too", () => {
    expect(thrown(() => ToolName.create("bad name")).message).not.toContain("grant");
  });

  it("keeps the names in the given order", () => {
    expect(ToolNames.create(["b", "a"]).values).toEqual(["b", "a"]);
  });

  it("isEmpty is true for no names and false otherwise", () => {
    expect(ToolNames.create([]).isEmpty()).toBe(true);
    expect(ToolNames.create(["read"]).isEmpty()).toBe(false);
  });
});
