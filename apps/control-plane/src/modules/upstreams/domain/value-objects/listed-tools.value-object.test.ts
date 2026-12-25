import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ListedTools } from "./listed-tools.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(raw: readonly unknown[], field: string, rule: string): void {
  const error = thrown(() => ListedTools.create(raw));
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(ErrorCodes.UPSTREAM_INVALID_RESPONSE);
  expect(error.details).toEqual([{ field, rule }]);
}

function tool(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { name, inputSchema: { type: "object" }, ...extra };
}

function many(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => tool(`tool_${String(i)}`));
}

describe("ListedTools", () => {
  it("ListedTools refuses duplicate names, more than 1000 tools, a definition over 64 KiB, a missing inputSchema and a non-string description", () => {
    expectRefused([tool("a"), tool("b"), tool("a")], "tools.name", ErrorRules.NOT_ALLOWED);
    expectRefused(many(1001), "tools", ErrorRules.LENGTH);
    expectRefused([tool("a", { description: "x".repeat(65_536) })], "tools", ErrorRules.LENGTH);
    expectRefused([{ name: "a" }], "tools.inputSchema", ErrorRules.REQUIRED);
    expectRefused([tool("a", { description: 1 })], "tools.description", ErrorRules.FORMAT);
  });

  it("refuses the whole list when one definition is invalid", () => {
    expectRefused([tool("a"), null, tool("c")], "tools", ErrorRules.FORMAT);
    expectRefused([tool("a"), tool("b"), tool("bad name")], "tools.name", ErrorRules.PATTERN);
  });

  it("accepts an empty list", () => {
    expect(ListedTools.create([]).definitions).toEqual([]);
  });

  it("accepts exactly 1000 tools", () => {
    expect(ListedTools.create(many(1000)).definitions).toHaveLength(1000);
  });

  it("keeps the definitions in the listed order", () => {
    const listed = ListedTools.create([tool("b"), tool("a"), tool("c")]);
    expect(listed.definitions.map((definition) => definition.name.value)).toEqual(["b", "a", "c"]);
  });
});
