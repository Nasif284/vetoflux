import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentKeyId } from "./agent-key-id.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

const V4 = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
const V7 = "01890a5d-ac96-774b-bcce-b302099a8057";

describe("AgentKeyId", () => {
  it.each([
    ["an empty string", ""],
    ["text that is not a UUID", "not-a-uuid"],
    ["a UUID with surrounding spaces", ` ${V4} `],
    ["the nil UUID", "00000000-0000-0000-0000-000000000000"],
    ["a UUID with a non RFC 9562 variant", "3f2b8c1e-5d4a-4e6f-1a7b-1c2d3e4f5a6b"],
  ])("refuses %s", (_label, raw) => {
    const error = thrown(() => AgentKeyId.create(raw));
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "keyId", rule: ErrorRules.UUID }]);
  });

  it("accepts a version 4 and a version 7 UUID", () => {
    expect(AgentKeyId.create(V4).value).toBe(V4);
    expect(AgentKeyId.create(V7).value).toBe(V7);
  });

  it("stores the value in lowercase and equals the same UUID in another case", () => {
    expect(AgentKeyId.create(V4.toUpperCase()).value).toBe(V4);
    expect(AgentKeyId.create(V4).equals(AgentKeyId.create(V4.toUpperCase()))).toBe(true);
  });

  it("does not equal a different id", () => {
    expect(AgentKeyId.create(V4).equals(AgentKeyId.create(V7))).toBe(false);
  });
});
