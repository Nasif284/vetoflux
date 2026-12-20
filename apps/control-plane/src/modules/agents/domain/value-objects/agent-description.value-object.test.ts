import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentDescription } from "./agent-description.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

describe("AgentDescription", () => {
  it("refuses 501 code points with a length error on the description field", () => {
    const error = thrown(() => AgentDescription.create("a".repeat(501)));
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "description", rule: ErrorRules.LENGTH }]);
  });

  it("refuses 501 emoji, counting each emoji as one code point", () => {
    const error = thrown(() => AgentDescription.create("😀".repeat(501)));
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "description", rule: ErrorRules.LENGTH }]);
  });

  it("accepts exactly 500 code points", () => {
    expect(AgentDescription.create("a".repeat(500)).value).toBe("a".repeat(500));
  });

  it("accepts 500 emoji although they use 1000 UTF-16 units", () => {
    expect(AgentDescription.create("😀".repeat(500)).value).toBe("😀".repeat(500));
  });

  it("measures the length after cleaning, not before", () => {
    const raw = `${"a".repeat(500)}\n\u202E  `;
    expect(AgentDescription.create(raw).value).toBe("a".repeat(500));
  });

  it("replaces a line break with a space", () => {
    expect(AgentDescription.create("first line\nsecond line").value).toBe("first line second line");
  });

  it("replaces a bidi override with a space", () => {
    expect(AgentDescription.create("Ada\u202ELovelace").value).toBe("Ada Lovelace");
  });

  it("trims the ends", () => {
    expect(AgentDescription.create("\n  reads tickets \t").value).toBe("reads tickets");
  });

  it("allows an empty description", () => {
    expect(AgentDescription.create("").value).toBe("");
  });

  it("gives an empty value when only unsafe characters are given", () => {
    expect(AgentDescription.create("\r\n\u202E\u2066 ").value).toBe("");
  });
});
