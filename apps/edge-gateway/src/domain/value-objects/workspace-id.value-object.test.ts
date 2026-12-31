import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { WorkspaceId } from "./workspace-id.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

const ID = "abcdef01-2345-4678-9abc-def012345678";

describe("WorkspaceId", () => {
  it.each([
    ["an empty string", ""],
    ["a word", "workspace"],
    ["no dashes", ID.replaceAll("-", "")],
    ["braces", `{${ID}}`],
    ["a non-hex character", `g${ID.slice(1)}`],
    ["one character short", ID.slice(1)],
    ["one character long", `${ID}0`],
    ["a leading space", ` ${ID}`],
    ["a trailing line break", `${ID}\n`],
    // The value goes into Redis key names, so pattern characters must not pass.
    ["a key pattern", "*"],
  ])("refuses %s", (_label, raw) => {
    const error = thrown(() => WorkspaceId.create(raw));
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("accepts a UUID", () => {
    expect(WorkspaceId.create(ID).value).toBe(ID);
  });

  it("lower-cases the value", () => {
    expect(WorkspaceId.create(ID.toUpperCase()).value).toBe(ID);
  });

  it("equals another WorkspaceId with the same value in any case", () => {
    expect(WorkspaceId.create(ID).equals(WorkspaceId.create(ID.toUpperCase()))).toBe(true);
    expect(
      WorkspaceId.create(ID).equals(WorkspaceId.create("11111111-1111-4111-8111-111111111111")),
    ).toBe(false);
  });
});
